import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { BC, type BcAccountRef, type BcBot, type BcGuildRef, type BcLink, type BcState } from '@shared/botchecker'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'
import BotCheckerDriver from './check.js'

const flog = moduleLog('botchecker')
const MAX_LOGS = 60

interface StatusEvent {
  link: BcLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface ScanResult {
  ok: boolean
  error?: string
  guild?: { id: string; name: string }
  bots?: BcBot[]
}
interface DriverLike {
  connect(token: string): Promise<{ ok: boolean; tag?: string | null; error?: string }>
  disconnect(): void
  listGuilds(): BcGuildRef[]
  scan(guildId: string): Promise<ScanResult>
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

export function setupBotChecker(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'botchecker')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (BotCheckerDriver as unknown as { new (): DriverLike })()

  let link: BcLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let guilds: BcGuildRef[] = []
  let guildId: string | null = null
  let bots: BcBot[] = []
  let scanning = false
  let logs: BcState['logs'] = []

  const accounts = (): BcAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): BcState => ({ link, tag, error, accountId, accounts: accounts(), guilds, guildId, bots, scanning, logs })

  const push = (): void => {
    getWindow()?.webContents.send(BC.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'online') {
      guilds = driver.listGuilds()
      flog.info(`compte connecté : ${s.tag ?? '?'} (${guilds.length} serveurs)`)
    } else {
      guilds = []
      guildId = null
      bots = []
    }
    push()
  })
  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })

  const connect = async (): Promise<void> => {
    if (!accountId || !listEntries().some((e) => e.id === accountId)) {
      error = 'aucun-compte'
      link = 'error'
      push()
      return
    }
    const token = revealEntry(accountId)
    if (!token) {
      error = 'token-introuvable'
      link = 'error'
      push()
      return
    }
    link = 'connecting'
    error = null
    push()
    await driver.connect(token)
  }

  ipcMain.handle(BC.getState, (): BcState => state())
  ipcMain.handle(BC.setAccount, (_e, id: string | null): BcState => {
    accountId = id || null
    save()
    return state()
  })
  ipcMain.handle(BC.connect, async (): Promise<BcState> => {
    await connect()
    return state()
  })
  ipcMain.handle(BC.disconnect, (): BcState => {
    driver.disconnect()
    return state()
  })
  ipcMain.handle(BC.scan, async (_e, gid: string) => {
    scanning = true
    guildId = String(gid)
    push()
    const r = await driver.scan(String(gid))
    scanning = false
    if (r.ok && r.bots) bots = r.bots
    push()
    return { ok: r.ok, error: r.error, count: r.bots ? r.bots.length : 0 }
  })
  ipcMain.handle(BC.clearLog, (): BcState => {
    logs = []
    return state()
  })

  flog.info('module Bot Checker prêt')

  return () => {
    try {
      driver.disconnect()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(BC.getState)
    ipcMain.removeHandler(BC.setAccount)
    ipcMain.removeHandler(BC.connect)
    ipcMain.removeHandler(BC.disconnect)
    ipcMain.removeHandler(BC.scan)
    ipcMain.removeHandler(BC.clearLog)
  }
}
