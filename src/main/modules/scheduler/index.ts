import { app, BrowserWindow, ipcMain } from 'electron'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { SCH, computeNextRun, type SchedJob, type SchedState } from '@shared/scheduler'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'

const flog = moduleLog('scheduler')

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) discord/1.0.9175 Chrome/128.0.6613.186 Electron/32.2.7 Safari/537.36'

const TICK_MS = 30_000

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

  const sendMessage = async (accountId: string, channelId: string, content: string): Promise<{ ok: boolean; error?: string }> => {
    const token = revealEntry(accountId)
    if (!token) return { ok: false, error: 'token-introuvable' }
    const cid = (channelId ?? '').trim()
    if (!/^\d{5,}$/.test(cid)) return { ok: false, error: 'channel-id-invalide' }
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

  const fire = async (job: SchedJob): Promise<void> => {
    const res = await sendMessage(job.accountId, job.channelId, job.content)
    job.lastRun = Date.now()
    job.runs += 1
    job.lastStatus = res.ok ? 'ok' : 'error'
    job.lastError = res.ok ? null : res.error ?? 'échec'
    if (res.ok) flog.info(`[${label(job.accountId)}] message envoyé → ${job.channelId}`)
    else flog.warn(`[${label(job.accountId)}] envoi échoué → ${job.channelId} : ${job.lastError}`)
    if (job.kind === 'once') {
      job.enabled = false
      job.nextRun = null
    } else {
      job.nextRun = computeNextRun(job, Date.now())
    }
  }

  // Scheduler loop: fire any due & enabled jobs.
  const tick = async (): Promise<void> => {
    const now = Date.now()
    const due = jobs.filter((j) => j.enabled && j.nextRun != null && j.nextRun <= now)
    if (!due.length) return
    for (const job of due) await fire(job)
    persist()
    push()
  }
  const timer = setInterval(() => void tick(), TICK_MS)

  // normalise nextRun on boot (e.g. machine was off) so nothing is lost silently
  for (const j of jobs) if (j.enabled && j.nextRun == null) j.nextRun = computeNextRun(j, Date.now())
  persist()

  // ---- IPC ----
  ipcMain.handle(SCH.getState, (): SchedState => state())

  ipcMain.handle(SCH.save, (_e, data: Partial<SchedJob>): SchedState => {
    const now = Date.now()
    if (data.id) {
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
        accountId: data.accountId ?? '',
        accountLabel: label(data.accountId ?? ''),
        channelId: data.channelId ?? '',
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
  })

  ipcMain.handle(SCH.remove, (_e, id: string): SchedState => {
    jobs = jobs.filter((j) => j.id !== id)
    persist()
    return push()
  })

  ipcMain.handle(SCH.toggle, (_e, id: string): SchedState => {
    jobs = jobs.map((j) => {
      if (j.id !== id) return j
      const enabled = !j.enabled
      return { ...j, enabled, nextRun: enabled ? computeNextRun({ ...j, enabled }, Date.now()) : null }
    })
    persist()
    return push()
  })

  ipcMain.handle(SCH.runNow, async (_e, id: string): Promise<{ ok: boolean; error?: string }> => {
    const job = jobs.find((j) => j.id === id)
    if (!job) return { ok: false, error: 'job-introuvable' }
    await fire(job)
    persist()
    push()
    return { ok: job.lastStatus === 'ok', error: job.lastError ?? undefined }
  })

  flog.info(`module Planificateur prêt — ${jobs.length} tâche(s)`)

  return () => {
    clearInterval(timer)
    persist()
    ipcMain.removeHandler(SCH.getState)
    ipcMain.removeHandler(SCH.save)
    ipcMain.removeHandler(SCH.remove)
    ipcMain.removeHandler(SCH.toggle)
    ipcMain.removeHandler(SCH.runNow)
  }
}
