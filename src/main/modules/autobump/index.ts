import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import { AB, type AbAccountRef, type AbLink, type AbLog, type AbState, type AbTask, type AbUser } from '@shared/autobump'
import { listEntries } from '../../vault'
import Bumper from './bumper.js'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'

export function setupAutoBump(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'autobump')
  const tasksPath = join(dir, 'tasks.json')
  const cfgPath = join(dir, 'account.json')
  mkdirSync(dir, { recursive: true })

  const bumper = new Bumper() as unknown as BumperInstance
  let logs: AbLog[] = []
  let saveTimer: NodeJS.Timeout | null = null

  let accountId: string | null = null
  let link: AbLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  try {
    const rawCfg = JSON.parse(readFileSync(cfgPath, 'utf8'))
    if (rawCfg && typeof rawCfg.accountId === 'string') accountId = rawCfg.accountId
  } catch {
    /* first run */
  }
  const saveCfg = (): void => {
    try {
      writeFileSync(cfgPath, JSON.stringify({ accountId }, null, 2), 'utf8')
    } catch {
      /* best effort */
    }
  }

  try {
    const saved = JSON.parse(readFileSync(tasksPath, 'utf8'))
    if (Array.isArray(saved)) bumper.loadTasks(saved)
  } catch {
    /* first run */
  }

  const send = (channel: string, payload: unknown): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
  }
  const saveSoon = (): void => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      try {
        writeFileSync(tasksPath, JSON.stringify(bumper.list(), null, 2), 'utf8')
      } catch {
        /* best effort */
      }
    }, 300)
  }

  const flog = moduleLog('autobump')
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
    accountId,
    accounts: accounts(),
    user: bumper.user,
    connected: link === 'online',
    tasks: bumper.list(),
    logs
  })

  const push = (): void => send(AB.event, state())

  // Shared connection: acquire / release the active account's single selfbot
  // login through the hub, and appear as an on/off script in the Selfbot panel.
  // Enabled bumps run on their own as soon as the account is online.
  const consumer = makeConsumer({
    id: 'autobump',
    nameKey: 'mod.autobump.name',
    driver: bumper,
    getAccountId: () => accountId,
    setAccountId: (id) => {
      accountId = id
      saveCfg()
    },
    onStatus: (l, tg, err) => {
      link = l
      tag = tg
      error = err
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      push()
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

  return () => {
    consumer.dispose()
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
