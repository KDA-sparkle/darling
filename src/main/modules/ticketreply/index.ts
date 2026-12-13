import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { TR, TR_DEFAULT_CONFIG, type TrAccountRef, type TrConfig, type TrLink, type TrLog, type TrState } from '@shared/ticketreply'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import TicketReplyDriver from './ticketreply.js'

const flog = moduleLog('ticketreply')
const MAX_LOGS = 60

interface StatusEvent {
  link: TrLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface RepliedEvent {
  guild: string
  channel: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: TrConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  listGuilds(): { id: string; name: string }[]
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'replied', cb: (r: RepliedEvent) => void): void
}

export function setupTicketReply(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'ticketreply')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let enabled = false
  let config: TrConfig = { ...TR_DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (typeof raw.enabled === 'boolean') enabled = raw.enabled
      if (raw.config && typeof raw.config === 'object') config = { ...TR_DEFAULT_CONFIG, ...raw.config }
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId, enabled, config }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (TicketReplyDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: TrLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let repliedCount = 0
  let logs: TrLog[] = []

  const accounts = (): TrAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): TrState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    enabled,
    config,
    guilds: driver.listGuilds(),
    repliedCount,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(TR.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('replied', (r) => {
    repliedCount += 1
    logs = [{ guild: r.guild, channel: r.channel, at: r.at }, ...logs].slice(0, MAX_LOGS)
    flog.info(`ticket répondu : ${r.guild} #${r.channel}`)
    push()
  })
  driver.on('log', (l) => {
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
  })

  const consumer = makeConsumer({
    id: 'ticketreply',
    nameKey: 'mod.ticketreply.name',
    driver,
    getAccountId: () => accountId,
    setAccountId: (id) => {
      accountId = id
      save()
    },
    onStatus: (l, tg, err) => {
      link = l
      tag = tg
      error = err
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      push()
    },
    onActiveChange: (on) => {
      enabled = on
      save()
      driver.setEnabled(on)
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(TR.getState, (): TrState => state())
  ipcMain.handle(TR.setAccount, (_e, id: string | null): TrState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(TR.connect, async (): Promise<TrState> => {
    await consumer.connect()
    driver.setEnabled(enabled)
    return state()
  })
  ipcMain.handle(TR.disconnect, (): TrState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(TR.setEnabled, (_e, on: boolean): TrState => {
    enabled = !!on
    save()
    driver.setEnabled(enabled)
    push()
    return state()
  })
  ipcMain.handle(TR.setConfig, (_e, patch: Partial<TrConfig>): TrState => {
    config = { ...config, ...(patch || {}) }
    save()
    driver.setConfig(config)
    push()
    return state()
  })
  ipcMain.handle(TR.clearLog, (): TrState => {
    logs = []
    repliedCount = 0
    push()
    return state()
  })

  flog.info('module Ticket Replier prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(TR.getState)
    ipcMain.removeHandler(TR.setAccount)
    ipcMain.removeHandler(TR.connect)
    ipcMain.removeHandler(TR.disconnect)
    ipcMain.removeHandler(TR.setEnabled)
    ipcMain.removeHandler(TR.setConfig)
    ipcMain.removeHandler(TR.clearLog)
  }
}
