import { app, BrowserWindow, ipcMain, Notification } from 'electron'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { SCH, computeNextRun, type SchedJob, type SchedState } from '@shared/scheduler'
import type { LinkSchedJob, LinkSchedAccount, LinkSchedDraft } from '@shared/link'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'
import { isMuted, notifyLog, showNotification } from '../notifications'
import { USER_AGENT } from '../../discord/clientIdentity'

const flog = moduleLog('scheduler')

// Lets the Phone Link host read and drive the scheduler with no IPC round-trip.
// setupScheduler wires it; null until then.
export interface SchedulerLinkBridge {
  list(): { jobs: LinkSchedJob[]; accounts: LinkSchedAccount[] }
  save(draft: LinkSchedDraft): SchedState
  toggle(id: string, on: boolean): SchedState
  remove(id: string): SchedState
  runNow(id: string): Promise<{ ok: boolean; error?: string }>
}
let schedulerBridge: SchedulerLinkBridge | null = null
export const schedulerLink = {
  list: (): { jobs: LinkSchedJob[]; accounts: LinkSchedAccount[] } =>
    schedulerBridge?.list() ?? { jobs: [], accounts: [] },
  save: (draft: LinkSchedDraft): SchedState | null => schedulerBridge?.save(draft) ?? null,
  toggle: (id: string, on: boolean): SchedState | null => schedulerBridge?.toggle(id, on) ?? null,
  remove: (id: string): SchedState | null => schedulerBridge?.remove(id) ?? null,
  runNow: (id: string): Promise<{ ok: boolean; error?: string }> =>
    schedulerBridge?.runNow(id) ?? Promise.resolve({ ok: false, error: 'offline' })
}

const TICK_MS = 30_000

// --- Anti-spam send gate ----------------------------------------------------
// Hard guarantee: two scheduled messages never leave at the same instant. Every
// real Discord send is funneled through this single queue, which forces a
// randomized minimum delay between one send and the next, globally across every
// job and every "run now". Reminders (local notifications) do not pass through
// it. This keeps the scheduler from being usable as a burst-spam tool even when
// many jobs share the exact same time: they are serialized and spread out.
const MIN_SEND_GAP_MS = 30_000
const MAX_SEND_GAP_MS = 60_000
let sendChain: Promise<unknown> = Promise.resolve()
let lastSendAt = 0

function gatedSend<T>(run: () => Promise<T>): Promise<T> {
  const task = sendChain.then(async () => {
    const gap = MIN_SEND_GAP_MS + Math.floor(Math.random() * (MAX_SEND_GAP_MS - MIN_SEND_GAP_MS + 1))
    const wait = Math.max(0, lastSendAt + gap - Date.now())
    if (wait > 0) {
      flog.info(`anti-spam : prochain envoi espacé de ${Math.round(wait / 1000)}s`)
      await new Promise((r) => setTimeout(r, wait))
    }
    lastSendAt = Date.now()
    return run()
  })
  // Keep the chain alive even if a send rejects, so one failure cannot wedge it.
  sendChain = task.then(
    () => undefined,
    () => undefined
  )
  return task
}

export function setupScheduler(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'scheduler')
  const storePath = join(dir, 'jobs.json')
  let jobs: SchedJob[] = []

  try {
    mkdirSync(dir, { recursive: true })
    if (existsSync(storePath)) {
      const raw = JSON.parse(readFileSync(storePath, 'utf8')) as { jobs?: SchedJob[] }
      if (raw && Array.isArray(raw.jobs)) jobs = raw.jobs
    }
  } catch {
    /* start empty */
  }

  const persist = (): void => {
    try {
      writeFileSync(storePath, JSON.stringify({ jobs }, null, 2), 'utf8')
    } catch {
      /* best-effort */
    }
  }
  const state = (): SchedState => ({ jobs })
  const push = (): SchedState => {
    const s = state()
    getWindow()?.webContents.send(SCH.event, s)
    return s
  }

  const label = (id: string): string => listEntries().find((e) => e.id === id)?.label ?? id

  // Resolved DM channels, keyed by `${accountId}:${userId}`, so an interval job
  // to a person does not re-open the DM on every send.
  const dmCache = new Map<string, string>()

  const openDm = async (token: string, accountId: string, userId: string): Promise<{ ok: boolean; channelId?: string; error?: string }> => {
    const key = `${accountId}:${userId}`
    const cached = dmCache.get(key)
    if (cached) return { ok: true, channelId: cached }
    try {
      const r = await fetch('https://discord.com/api/v9/users/@me/channels', {
        method: 'POST',
        headers: { Authorization: token, 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
        body: JSON.stringify({ recipient_id: userId })
      })
      if (!r.ok) {
        const text = await r.text().catch(() => '')
        return { ok: false, error: `DM HTTP ${r.status} ${text.slice(0, 160)}` }
      }
      const j = (await r.json()) as { id?: string }
      if (!j.id) return { ok: false, error: 'dm-channel-introuvable' }
      dmCache.set(key, j.id)
      return { ok: true, channelId: j.id }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  }

  const sendMessage = async (
    accountId: string,
    channelId: string,
    content: string,
    target?: 'channel' | 'user'
  ): Promise<{ ok: boolean; error?: string }> => {
    const token = revealEntry(accountId)
    if (!token) return { ok: false, error: 'token-introuvable' }
    const id = (channelId ?? '').trim()
    if (!/^\d{5,}$/.test(id)) return { ok: false, error: 'id-invalide' }
    let cid = id
    if (target === 'user') {
      const dm = await openDm(token, accountId, id)
      if (!dm.ok || !dm.channelId) return { ok: false, error: dm.error ?? 'dm-echec' }
      cid = dm.channelId
    }
    try {
      const r = await fetch(`https://discord.com/api/v9/channels/${cid}/messages`, {
        method: 'POST',
        headers: {
          Authorization: token,
          'Content-Type': 'application/json',
          'User-Agent': USER_AGENT
        },
        body: JSON.stringify({ content })
      })
      if (r.ok) return { ok: true }
      const text = await r.text().catch(() => '')
      return { ok: false, error: `HTTP ${r.status} ${text.slice(0, 160)}` }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  }

  const showReminder = (content: string): { ok: boolean; error?: string } => {
    if (!Notification.isSupported()) return { ok: false, error: 'notifications-indisponibles' }
    if (isMuted('scheduler')) return { ok: false, error: 'module-en-sourdine' }
    return showNotification('scheduler', 'Darling', content) ? { ok: true } : { ok: false, error: 'notification-impossible' }
  }

  // Jobs currently mid-send, so neither an overlapping tick nor a manual run can
  // fire the same job twice while its (possibly delayed) send is in flight.
  const inFlight = new Set<string>()
  let ticking = false

  const fire = async (job: SchedJob): Promise<void> => {
    if (inFlight.has(job.id)) return
    inFlight.add(job.id)
    try {
      const reminder = job.type === 'reminder'
      const res = reminder
        ? showReminder(job.content)
        : await gatedSend(() => sendMessage(job.accountId, job.channelId, job.content, job.target))
      job.lastRun = Date.now()
      job.runs += 1
      job.lastStatus = res.ok ? 'ok' : 'error'
      job.lastError = res.ok ? null : res.error ?? 'échec'
      if (reminder) {
        if (res.ok) flog.info('rappel affiché')
        else {
          flog.warn(`rappel non affiché : ${job.lastError}`)
          const why = job.lastError === 'module-en-sourdine' ? 'module en sourdine' : job.lastError
          notifyLog('scheduler', 'error', `rappel non notifié (${why}) : ${job.content.slice(0, 60)}`, null, job.id)
        }
      } else if (res.ok) {
        flog.info(`[${label(job.accountId)}] message envoyé → ${job.channelId}`)
        notifyLog('scheduler', 'ok', 'message programmé envoyé', `${label(job.accountId)} · ${job.channelId}`, job.id)
      } else {
        flog.warn(`[${label(job.accountId)}] envoi échoué → ${job.channelId} : ${job.lastError}`)
        notifyLog('scheduler', 'error', `envoi programmé échoué : ${job.lastError}`, `${label(job.accountId)} · ${job.channelId}`, job.id)
      }
      if (job.kind === 'once') {
        job.enabled = false
        job.nextRun = null
      } else {
        job.nextRun = computeNextRun(job, Date.now())
      }
    } finally {
      inFlight.delete(job.id)
    }
  }

  // Scheduler loop: fire any due & enabled jobs. A single run at a time (the
  // guard), one job after another, each send spaced by the anti-spam gate, so a
  // batch sharing the same time can never leave simultaneously. Persist after
  // each send so a crash mid-batch keeps whatever already went out.
  const dueJobs = (reminders: boolean): SchedJob[] => {
    const now = Date.now()
    return jobs.filter(
      (j) => (j.type === 'reminder') === reminders && j.enabled && j.nextRun != null && j.nextRun <= now && !inFlight.has(j.id)
    )
  }
  const run = async (due: SchedJob[]): Promise<void> => {
    for (const job of due) {
      await fire(job)
      persist()
      push()
    }
  }
  const tick = async (): Promise<void> => {
    // a reminder sends nothing to Discord: it never waits behind the spaced messages
    await run(dueJobs(true))
    if (ticking) return
    ticking = true
    try {
      await run(dueJobs(false))
    } finally {
      ticking = false
    }
  }
  const timer = setInterval(() => void tick(), TICK_MS)

  // normalise nextRun on boot (e.g. machine was off) so nothing is lost silently
  for (const j of jobs) if (j.enabled && j.nextRun == null) j.nextRun = computeNextRun(j, Date.now())
  persist()

  // ---- operations (shared by IPC and the Phone Link bridge) ----
  const doSave = (data: Partial<SchedJob>): SchedState => {
    const now = Date.now()
    if (data.id && jobs.some((j) => j.id === data.id)) {
      jobs = jobs.map((j) => {
        if (j.id !== data.id) return j
        const merged = { ...j, ...data } as SchedJob
        merged.accountLabel = label(merged.accountId)
        merged.nextRun = computeNextRun(merged, now)
        return merged
      })
    } else {
      const job: SchedJob = {
        id: randomUUID(),
        type: data.type === 'reminder' ? 'reminder' : 'message',
        accountId: data.accountId ?? '',
        accountLabel: label(data.accountId ?? ''),
        channelId: data.channelId ?? '',
        target: data.target === 'user' ? 'user' : 'channel',
        content: data.content ?? '',
        kind: data.kind ?? 'once',
        when: data.when ?? null,
        time: data.time ?? null,
        intervalMin: data.intervalMin ?? null,
        enabled: data.enabled ?? true,
        nextRun: null,
        lastRun: null,
        lastStatus: null,
        lastError: null,
        runs: 0
      }
      job.nextRun = computeNextRun(job, now)
      jobs = [job, ...jobs]
    }
    persist()
    flog.info('planification enregistrée')
    return push()
  }

  const doRemove = (id: string): SchedState => {
    jobs = jobs.filter((j) => j.id !== id)
    persist()
    return push()
  }

  const doToggle = (id: string, on?: boolean): SchedState => {
    jobs = jobs.map((j) => {
      if (j.id !== id) return j
      const enabled = on ?? !j.enabled
      return { ...j, enabled, nextRun: enabled ? computeNextRun({ ...j, enabled }, Date.now()) : null }
    })
    persist()
    return push()
  }

  const doRunNow = async (id: string): Promise<{ ok: boolean; error?: string }> => {
    const job = jobs.find((j) => j.id === id)
    if (!job) return { ok: false, error: 'job-introuvable' }
    await fire(job)
    persist()
    push()
    return { ok: job.lastStatus === 'ok', error: job.lastError ?? undefined }
  }

  // ---- IPC ----
  ipcMain.handle(SCH.getState, (): SchedState => state())
  ipcMain.handle(SCH.save, (_e, data: Partial<SchedJob>): SchedState => doSave(data))
  ipcMain.handle(SCH.remove, (_e, id: string): SchedState => doRemove(id))
  ipcMain.handle(SCH.toggle, (_e, id: string): SchedState => doToggle(id))
  ipcMain.handle(SCH.runNow, (_e, id: string): Promise<{ ok: boolean; error?: string }> => doRunNow(id))

  // ---- Phone Link bridge ----
  const toLink = (j: SchedJob): LinkSchedJob => ({
    id: j.id,
    type: j.type === 'reminder' ? 'reminder' : 'message',
    accountId: j.accountId,
    accountLabel: j.accountLabel,
    target: j.target === 'user' ? 'user' : 'channel',
    channelId: j.channelId,
    content: j.content,
    kind: j.kind,
    when: j.when,
    time: j.time,
    intervalMin: j.intervalMin,
    enabled: j.enabled,
    nextRun: j.nextRun,
    lastStatus: j.lastStatus
  })
  schedulerBridge = {
    list: () => ({
      jobs: jobs.map(toLink),
      accounts: listEntries().map((e) => ({ id: e.id, label: e.label }))
    }),
    save: (draft) => doSave(draft as Partial<SchedJob>),
    toggle: (id, on) => doToggle(id, on),
    remove: (id) => doRemove(id),
    runNow: (id) => doRunNow(id)
  }

  flog.info(`module Planificateur prêt, ${jobs.length} tâche(s)`)

  return () => {
    clearInterval(timer)
    persist()
    schedulerBridge = null
    ipcMain.removeHandler(SCH.getState)
    ipcMain.removeHandler(SCH.save)
    ipcMain.removeHandler(SCH.remove)
    ipcMain.removeHandler(SCH.toggle)
    ipcMain.removeHandler(SCH.runNow)
  }
}
