import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import { AB, type AbAccountRef, type AbLink, type AbLog, type AbState, type AbTask, type AbUser } from '@shared/autobump'
import { listEntries } from '../../vault'
import Bumper from './bumper.js'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'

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

  const bumper = new Bumper() as unknown as BumperInstance
  let logs: AbLog[] = []
  let saveTimer: NodeJS.Timeout | null = null

  let link: AbLink = 'offline'
  let tag: string | null = null
  let error: string | null = null

  // The account whose tasks are currently loaded in the Bumper. Saves always go
  // to THIS account, never to whatever is "current" at write time.
  let loadedFor: string | null = currentId()
  bumper.loadTasks(store.getConfig(loadedFor).tasks)

  const send = (channel: string, payload: unknown): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
  }
  const flush = (): void => {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    if (loadedFor) store.setConfig(loadedFor, { tasks: bumper.list() })
  }
  const saveSoon = (): void => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      saveTimer = null
      if (loadedFor) store.setConfig(loadedFor, { tasks: bumper.list() })
    }, 300)
  }

  bumper.on('log', (entry: AbLog) => {
    logs = [...logs, entry].slice(-300)
    flog.write(entry.level, entry.task ? `[${entry.task}] ${entry.text}` : entry.text)
    send(AB.log, entry)
  })
  bumper.on('tasks', (tasks: AbTask[]) => {
    send(AB.tasks, tasks)
    saveSoon()
  })

  const accounts = (): AbAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): AbState => ({
    link,
    tag,
    error,
    accountId: currentId(),
    accounts: accounts(),
    user: bumper.user,
    connected: link === 'online',
    tasks: bumper.list(),
    logs
  })

  const push = (): void => send(AB.event, state())

  // Swap the Bumper's task list to another account's. The consumer always
  // drops the shared client BEFORE calling setAccountId (setAccount =
  // disconnect, setAccountId, reconnect), so tick() is a no-op here: no bump can
  // fire for the outgoing account's tasks on the incoming account. A bump that
  // was already in flight fails on the dropped client and is discarded
  // (bumper.bump checks the task is still in its map before updating it).
  const switchTasks = (id: string | null): void => {
    flush()
    loadedFor = id
    bumper.loadTasks(store.getConfig(id).tasks)
    send(AB.tasks, bumper.list())
  }

  // Shared connection: acquire / release the active account's single selfbot
  // login through the hub, and appear as an on/off script in the Selfbot panel.
  // Enabled bumps run on their own as soon as the account is online
  // (useClient -> resume spreads overdue tasks out, as before).
  const consumer = makeConsumer({
    id: 'autobump',
    nameKey: 'mod.autobump.name',
    getActivity: () => ({ count: bumper.list().reduce((n, t) => n + (t.count || 0), 0), labelKey: 'sbact.bumps' }),
    driver: bumper,
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
      if (id !== loadedFor) switchTasks(id)
    },
    onStatus: (l, tg, err) => {
      link = l
      tag = tg
      error = err
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      push()
    },
    // No driver-side on/off (each task has its own): just remember, per
    // account, that the hub switched this script on or off.
    onActiveChange: (on) => {
      store.setEnabled(currentId(), on)
    }
  })

  ipcMain.handle(AB.getState, () => state())
  ipcMain.handle(AB.setAccount, (_e, id: string | null) => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(AB.connect, async () => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(AB.disconnect, () => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(AB.guilds, () => bumper.getGuilds())
  ipcMain.handle(AB.channels, (_e, guildId: string) => bumper.getChannels(guildId))
  ipcMain.handle(AB.commands, (_e, channelId: string) => bumper.getCommands(channelId))
  ipcMain.handle(AB.saveTask, (_e, data: Partial<AbTask>) => bumper.saveTask(data))
  ipcMain.handle(AB.removeTask, (_e, id: string) => bumper.removeTask(id))
  ipcMain.handle(AB.startTask, (_e, id: string) => bumper.startTask(id))
  ipcMain.handle(AB.stopTask, (_e, id: string) => bumper.stopTask(id))
  ipcMain.handle(AB.bumpNow, (_e, id: string) => bumper.bumpNow(id))

  flog.info('module Auto-Bump prêt (bumps par compte)')

  return () => {
    consumer.dispose()
    flush()
  }
}

interface BumperInstance {
  on(ev: string, cb: (payload: never) => void): void
  loadTasks(tasks: unknown[]): void
  list(): AbTask[]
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
