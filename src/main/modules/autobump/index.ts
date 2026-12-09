import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import { AB, type AbLog, type AbState, type AbTask, type AbUser } from '@shared/autobump'
import { revealEntry } from '../../vault'
import Bumper from './bumper.js'
import { moduleLog } from '../../logging'

export function setupAutoBump(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'autobump')
  const tasksPath = join(dir, 'tasks.json')
  mkdirSync(dir, { recursive: true })

  const bumper = new Bumper() as unknown as BumperInstance
  let user: AbUser | null = null
  let logs: AbLog[] = []
  let saveTimer: NodeJS.Timeout | null = null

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

  const resolveToken = (opts: { vaultId?: string; token?: string }): string | null => {
    if (opts.vaultId) return revealEntry(opts.vaultId)
    const t = (opts.token ?? '').trim()
    return t || null
  }

  const state = (): AbState => ({ user, connected: !!user, tasks: bumper.list(), logs })

  ipcMain.handle(AB.getState, () => state())
  ipcMain.handle(AB.login, async (_e, opts: { vaultId?: string; token?: string }) => {
    const token = resolveToken(opts)
    if (!token) return { ok: false, error: 'No token provided' }
    try {
      user = await bumper.login(token)
      // Resume any bumps that were enabled in a previous session — they run on
      // their own as soon as the account is back online.
      bumper.resume()
      return { ok: true, user }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })
  ipcMain.handle(AB.logout, async () => {
    await bumper.logout()
    user = null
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
    void bumper.logout()
  }
}

interface BumperInstance {
  on(ev: string, cb: (payload: never) => void): void
  loadTasks(tasks: unknown[]): void
  list(): AbTask[]
  login(token: string): Promise<AbUser>
  logout(): Promise<void>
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
