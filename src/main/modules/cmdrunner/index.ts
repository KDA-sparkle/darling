import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { CR, CR_DEFAULT_CONFIG, CR_INTERVAL_FLOOR, CR_MAX_COMMANDS, type CrAccountRef, type CrCommand, type CrConfig, type CrLink, type CrLog, type CrStat, type CrState } from '@shared/cmdrunner'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import CmdRunnerDriver from './cmdrunner.js'

const flog = moduleLog('cmdrunner')
const MAX_LOGS = 80

interface StatusEvent {
  link: CrLink
  tag: string | null
  error: string | null
}
interface Sent {
  id: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: CrConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: CrLog) => void): void
  on(event: 'sent', cb: (s: Sent) => void): void
}

function sanitizeCommand(raw: unknown): CrCommand | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = typeof r.id === 'string' && r.id ? r.id : `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  return {
    id,
    label: typeof r.label === 'string' ? r.label.slice(0, 60) : '',
    channelId: typeof r.channelId === 'string' ? r.channelId.replace(/\D/g, '') : '',
    text: typeof r.text === 'string' ? r.text.slice(0, 1800) : '',
    intervalSec: Math.max(CR_INTERVAL_FLOOR, Number(r.intervalSec) || CR_INTERVAL_FLOOR),
    jitterSec: Math.max(0, Number(r.jitterSec) || 0),
    typing: r.typing !== false,
    enabled: r.enabled !== false
  }
}

export function setupCmdRunner(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'cmdrunner')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let enabled = false
  let config: CrConfig = { ...CR_DEFAULT_CONFIG, commands: [] }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (typeof raw.enabled === 'boolean') enabled = raw.enabled
      if (raw.config && Array.isArray(raw.config.commands)) {
        config = { commands: raw.config.commands.map(sanitizeCommand).filter(Boolean).slice(0, CR_MAX_COMMANDS) as CrCommand[] }
      }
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

  const driver = new (CmdRunnerDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)
  driver.setEnabled(enabled)

  let link: CrLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let stats: Record<string, CrStat> = {}
  let logs: CrLog[] = []

  const accounts = (): CrAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): CrState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    enabled,
    config,
    stats,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(CR.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('sent', (s) => {
    const prev = stats[s.id] || { sent: 0, lastAt: null }
    stats = { ...stats, [s.id]: { sent: prev.sent + 1, lastAt: s.at } }
    push()
  })
  driver.on('log', (l) => {
    logs = [l, ...logs].slice(0, MAX_LOGS)
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
    push()
  })

  const consumer = makeConsumer({
    id: 'cmdrunner',
    nameKey: 'mod.cmdrunner.name',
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
  ipcMain.handle(CR.getState, (): CrState => state())
  ipcMain.handle(CR.setAccount, (_e, id: string | null): CrState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(CR.connect, async (): Promise<CrState> => {
    await consumer.connect()
    driver.setEnabled(enabled)
    return state()
  })
  ipcMain.handle(CR.disconnect, (): CrState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(CR.setEnabled, (_e, on: boolean): CrState => {
    enabled = !!on
    save()
    driver.setEnabled(enabled)
    push()
    return state()
  })
  ipcMain.handle(CR.setConfig, (_e, patch: Partial<CrConfig>): CrState => {
    if (patch && Array.isArray(patch.commands)) {
      config = { commands: patch.commands.map(sanitizeCommand).filter(Boolean).slice(0, CR_MAX_COMMANDS) as CrCommand[] }
      // Drop stats for removed commands.
      const live = new Set(config.commands.map((c) => c.id))
      stats = Object.fromEntries(Object.entries(stats).filter(([k]) => live.has(k)))
    }
    save()
    driver.setConfig(config)
    push()
    return state()
  })
  ipcMain.handle(CR.clearLog, (): CrState => {
    logs = []
    push()
    return state()
  })

  flog.info('module Command Runner prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(CR.getState)
    ipcMain.removeHandler(CR.setAccount)
    ipcMain.removeHandler(CR.connect)
    ipcMain.removeHandler(CR.disconnect)
    ipcMain.removeHandler(CR.setEnabled)
    ipcMain.removeHandler(CR.setConfig)
    ipcMain.removeHandler(CR.clearLog)
  }
}
