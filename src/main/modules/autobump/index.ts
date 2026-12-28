import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import { AB, type AbAccountRef, type AbLink, type AbLog, type AbState, type AbTask, type AbUser } from '@shared/autobump'
import type { LinkAbAccount, LinkAbTask } from '@shared/link'
import { listEntries } from '../../vault'
import Bumper from './bumper.js'
import { moduleLog } from '../../logging'
import { notifyLog } from '../notifications'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'

// Lets the Phone Link host read and drive Auto-Bump with no IPC round-trip.
// setupAutoBump wires it; null until then.
export interface AutobumpLinkBridge {
  list(): LinkAbAccount[]
  setInterval(accountId: string, taskId: string, minutes: number): boolean
  toggle(accountId: string, taskId: string, on: boolean): boolean
  runNow(accountId: string, taskId: string): boolean
  remove(accountId: string, taskId: string): boolean
}
let autobumpBridge: AutobumpLinkBridge | null = null
export const autobumpLink = {
  list: (): LinkAbAccount[] => autobumpBridge?.list() ?? [],
  setInterval: (accountId: string, taskId: string, minutes: number): boolean =>
    autobumpBridge?.setInterval(accountId, taskId, minutes) ?? false,
  toggle: (accountId: string, taskId: string, on: boolean): boolean =>
    autobumpBridge?.toggle(accountId, taskId, on) ?? false,
  runNow: (accountId: string, taskId: string): boolean => autobumpBridge?.runNow(accountId, taskId) ?? false,
  remove: (accountId: string, taskId: string): boolean => autobumpBridge?.remove(accountId, taskId) ?? false
}

// What the per-account store keeps for each account: its own bump tasks
// (channel, bot command, interval, window, counters...).
interface Stored {
  tasks: AbTask[]
}

function sanitizeStored(c: Stored): Stored {
  const tasks = Array.isArray(c.tasks)
    ? c.tasks.filter((t): t is AbTask => !!t && typeof t === 'object' && typeof (t as AbTask).id === 'string')
    : []
  return { tasks }
}

export function setupAutoBump(getWindow: () => BrowserWindow | null): () => void {
  const flog = moduleLog('autobump')
  const dir = join(app.getPath('userData'), 'autobump')
  const tasksPath = join(dir, 'tasks.json')
  const cfgPath = join(dir, 'account.json')
  const storePath = join(dir, 'config.json')

  // Legacy layout (before the per-account store): account.json { accountId } +
  // tasks.json [tasks] for that one account. Read it before the store exists
  // (first run only: once config.json is there, it is the source of truth).
  // The old files are left on disk untouched, as a backup.
  let legacy: { id: string | null; tasks: AbTask[] } | null = null
  if (!existsSync(storePath)) {
    let id: string | null = null
    let tasks: AbTask[] = []
    try {
      const rawCfg = JSON.parse(readFileSync(cfgPath, 'utf8'))
      if (rawCfg && typeof rawCfg.accountId === 'string') id = rawCfg.accountId
    } catch {
      /* no legacy account */
    }
    try {
      const saved = JSON.parse(readFileSync(tasksPath, 'utf8'))
      if (Array.isArray(saved)) tasks = sanitizeStored({ tasks: saved }).tasks
    } catch {
      /* no legacy tasks */
    }
    if (id || tasks.length) legacy = { id, tasks }
  }

  const store = createPerAccountStore<Stored>({
    module: 'autobump',
    defaults: { tasks: [] },
    sanitize: sanitizeStored
  })
  if (legacy) {
    // Tasks always belonged to the selected account; if none was saved, give
    // them to the first vault account rather than lose them.
    const owner = legacy.id ?? listEntries()[0]?.id ?? null
    if (owner) {
      store.setCurrentAccountId(owner)
      store.setConfig(owner, { tasks: legacy.tasks })
      flog.info(`anciens bumps repris sur leur compte (${legacy.tasks.length})`)
    } else if (legacy.tasks.length) {
      flog.warn('anciens bumps sans compte ni compte dans le coffre : laissés dans tasks.json')
    }
  }

  const currentId = (): string | null => store.getCurrentAccountId()

  const send = (channel: string, payload: unknown): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
  }

  // One Bumper per account, kept alive even while offline so its tasks can be
  // edited, and so every enabled account bumps on its own login at the same
  // time (hub rework, Phase 3). Logs and save timers are per account too.
  const bumpers = new Map<string, BumperInstance>()
  const logsByAcct = new Map<string, AbLog[]>()
  const logsFor = (id: string | null): AbLog[] => (id ? logsByAcct.get(id) ?? [] : [])
  const saveTimers = new Map<string, NodeJS.Timeout>()

  const saveSoonFor = (id: string): void => {
    const prev = saveTimers.get(id)
    if (prev) clearTimeout(prev)
    saveTimers.set(
      id,
      setTimeout(() => {
        saveTimers.delete(id)
        const b = bumpers.get(id)
        if (b) store.setConfig(id, { tasks: b.list() })
      }, 300)
    )
  }
  const flushFor = (id: string): void => {
    const t = saveTimers.get(id)
    if (t) {
      clearTimeout(t)
      saveTimers.delete(id)
    }
    const b = bumpers.get(id)
    if (b) store.setConfig(id, { tasks: b.list() })
  }

  const sendIfSelected = (id: string, channel: string, payload: unknown): void => {
    if (id === currentId()) send(channel, payload)
  }

  // Get (or lazily build) an account's Bumper: its tasks are loaded from the
  // store and its listeners wired once, keyed by account.
  const bumperFor = (id: string | null): BumperInstance | null => {
    if (!id) return null
    let b = bumpers.get(id)
    if (!b) {
      b = new Bumper() as unknown as BumperInstance
      b.loadTasks(store.getConfig(id).tasks)
      b.on('log', (entry: AbLog) => {
        logsByAcct.set(id, [...logsFor(id), entry].slice(-300))
        flog.write(entry.level, entry.task ? `[${entry.task}] ${entry.text}` : entry.text)
          const task = b?.list().find((t) => t.id === entry.taskId)
          const account = listEntries().find((e) => e.id === id)?.label
          // the line already names its task: only the account is added
          const where = entry.task ? [account] : [account, task?.guildName, task?.channelName && `#${task.channelName}`]
          notifyLog(
            'autobump',
            entry.level,
            entry.task ? `[${entry.task}] ${entry.text}` : entry.text,
            where.filter(Boolean).join(' · ') || null,
            `${id}|${entry.taskId ?? ''}`
          )
        sendIfSelected(id, AB.log, entry)
      })
      b.on('tasks', (tasks: AbTask[]) => {
        sendIfSelected(id, AB.tasks, tasks)
        saveSoonFor(id)
      })
      bumpers.set(id, b)
    }
    return b
  }

  const accounts = (): AbAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): AbState => {
    const id = currentId()
    const b = bumperFor(id)
    const st = multi.statusFor(id)
    return {
      link: st.link as AbLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      user: b ? b.user : null,
      connected: st.link === 'online',
      tasks: b ? b.list() : [],
      logs: logsFor(id)
    }
  }

  const push = (): void => send(AB.event, state())

  // Shared connections: run the bumps on every enabled account at once through
  // the hub, and appear as an on/off script in the Selfbot panel. Enabled bumps
  // run on their own as soon as the account is online (useClient -> resume
  // spreads overdue tasks out, as before).
  const multi = makeMultiConsumer<Stored>({
    id: 'autobump',
    nameKey: 'mod.autobump.name',
    store,
    // The Bumper instance is the client driver, reused across reconnects.
    createDriver: (id) => bumperFor(id) as unknown as { useClient(c: unknown): void; dropClient(): void },
    getActivity: (id) => ({ count: (bumperFor(id)?.list() ?? []).reduce((n, t) => n + (t.count || 0), 0), labelKey: 'sbact.bumps' }),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id, AB.event, state())
    }
  })

  void multi.resumeSaved()

  ipcMain.handle(AB.getState, () => state())
  ipcMain.handle(AB.setAccount, (_e, id: string | null) => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(AB.connect, async () => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(AB.disconnect, () => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(AB.guilds, () => bumperFor(currentId())?.getGuilds() ?? [])
  ipcMain.handle(AB.channels, (_e, guildId: string) => bumperFor(currentId())?.getChannels(guildId) ?? [])
  ipcMain.handle(AB.commands, (_e, channelId: string) => bumperFor(currentId())?.getCommands(channelId) ?? Promise.resolve([]))
  ipcMain.handle(AB.saveTask, (_e, data: Partial<AbTask>) => bumperFor(currentId())?.saveTask(data))
  ipcMain.handle(AB.removeTask, (_e, id: string) => bumperFor(currentId())?.removeTask(id))
  ipcMain.handle(AB.startTask, (_e, id: string) => bumperFor(currentId())?.startTask(id))
  ipcMain.handle(AB.stopTask, (_e, id: string) => bumperFor(currentId())?.stopTask(id))
  ipcMain.handle(AB.bumpNow, (_e, id: string) => bumperFor(currentId())?.bumpNow(id))

  // ---- Phone Link bridge: read tasks and edit interval / enable / delete from
  // the phone. Creating a task stays on the PC (it needs channel/command browse).
  const abTaskExists = (accountId: string, taskId: string): boolean =>
    (bumperFor(accountId)?.list() ?? []).some((t) => t.id === taskId)
  autobumpBridge = {
    list: (): LinkAbAccount[] =>
      accounts().map((a) => {
        const b = bumperFor(a.id)
        const tasks: LinkAbTask[] = (b?.list() ?? []).map((t) => ({
          id: t.id,
          name: t.name,
          guildName: t.guildName,
          channelName: t.channelName,
          botName: t.botName,
          command: t.command,
          intervalMinutes: t.intervalMinutes,
          enabled: t.enabled,
          nextAt: t.nextAt,
          lastAt: t.lastAt,
          count: t.count
        }))
        return { accountId: a.id, label: a.label, link: multi.statusFor(a.id).link as string, tasks }
      }),
    setInterval: (accountId, taskId, minutes): boolean => {
      if (!abTaskExists(accountId, taskId)) return false
      bumperFor(accountId)?.saveTask({ id: taskId, intervalMinutes: Math.max(1, Math.round(minutes)) })
      flushFor(accountId)
      return true
    },
    toggle: (accountId, taskId, on): boolean => {
      if (!abTaskExists(accountId, taskId)) return false
      const b = bumperFor(accountId)
      if (on) b?.startTask(taskId)
      else b?.stopTask(taskId)
      flushFor(accountId)
      return true
    },
    runNow: (accountId, taskId): boolean => {
      if (!abTaskExists(accountId, taskId)) return false
      bumperFor(accountId)?.bumpNow(taskId)
      flushFor(accountId)
      return true
    },
    remove: (accountId, taskId): boolean => {
      if (!abTaskExists(accountId, taskId)) return false
      bumperFor(accountId)?.removeTask(taskId)
      flushFor(accountId)
      return true
    }
  }

  flog.info('module Auto-Bump prêt (multi-comptes)')

  return () => {
    autobumpBridge = null
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    for (const id of bumpers.keys()) flushFor(id)
  }
}

interface BumperInstance {
  on(ev: string, cb: (payload: never) => void): void
  loadTasks(tasks: unknown[]): void
  list(): AbTask[]
  saveTask(data: Partial<AbTask>): AbTask
  removeTask(id: string): void
  startTask(id: string): void
  stopTask(id: string): void
  bumpNow(id: string): void
  useClient(client: unknown): void
  dropClient(): void
  user: AbUser | null
  getGuilds(): { id: string; name: string; icon: string | null }[]
  getChannels(guildId: string): { id: string; name: string; category: string | null }[]
  getCommands(channelId: string): Promise<{ botId: string; botName: string; command: string; description: string }[]>
  saveTask(data: Partial<AbTask>): AbTask
  removeTask(id: string): void
  startTask(id: string): void
  stopTask(id: string): void
  bumpNow(id: string): void
  resume(): void
}
