import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { GF, type GfAccountRef, type GfConfig, type GfLink, type GfState } from '@shared/gifforward'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'
import GifForwardDriver from './gif.js'

const flog = moduleLog('gifforward')
const MAX_LOGS = 60

const DEFAULT_CONFIG: GfConfig = {
  enabled: true,
  forwardChannelId: '',
  includeAttachments: true,
  includeSource: true,
  ignoredChannelIds: []
}

interface StatusEvent {
  link: GfLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  connect(token: string): Promise<{ ok: boolean; tag?: string | null; error?: string }>
  disconnect(): void
  setConfig(patch: Partial<GfConfig>): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'count', cb: () => void): void
}

export function setupGifForward(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'gifforward')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let config: GfConfig = { ...DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (raw.config && typeof raw.config === 'object') {
        config = { ...DEFAULT_CONFIG, ...raw.config }
        if (!Array.isArray(config.ignoredChannelIds)) config.ignoredChannelIds = []
      }
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId, config }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (GifForwardDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: GfLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let forwarded = 0
  let logs: GfState['logs'] = []

  const accounts = (): GfAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): GfState => ({ link, tag, error, accountId, accounts: accounts(), config, forwarded, logs })

  const push = (): void => {
    getWindow()?.webContents.send(GF.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    push()
  })
  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('count', () => {
    forwarded += 1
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

  ipcMain.handle(GF.getState, (): GfState => state())
  ipcMain.handle(GF.setAccount, (_e, id: string | null): GfState => {
    accountId = id || null
    save()
    return state()
  })
  ipcMain.handle(GF.setConfig, (_e, patch: Partial<GfConfig>): GfState => {
    config = { ...config, ...(patch || {}) }
    if (!Array.isArray(config.ignoredChannelIds)) config.ignoredChannelIds = []
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(GF.connect, async (): Promise<GfState> => {
    await connect()
    return state()
  })
  ipcMain.handle(GF.disconnect, (): GfState => {
    driver.disconnect()
    return state()
  })
  ipcMain.handle(GF.addIgnore, (_e, channelId: string): GfState => {
    const id = String(channelId || '').trim()
    if (/^\d{5,25}$/.test(id) && !config.ignoredChannelIds.includes(id)) {
      config = { ...config, ignoredChannelIds: [...config.ignoredChannelIds, id] }
      driver.setConfig(config)
      save()
    }
    return state()
  })
  ipcMain.handle(GF.removeIgnore, (_e, channelId: string): GfState => {
    const id = String(channelId || '').trim()
    config = { ...config, ignoredChannelIds: config.ignoredChannelIds.filter((c) => c !== id) }
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(GF.clearLog, (): GfState => {
    logs = []
    return state()
  })

  flog.info('module GIF Forwarder prêt')

  return () => {
    try {
      driver.disconnect()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(GF.getState)
    ipcMain.removeHandler(GF.setAccount)
    ipcMain.removeHandler(GF.setConfig)
    ipcMain.removeHandler(GF.connect)
    ipcMain.removeHandler(GF.disconnect)
    ipcMain.removeHandler(GF.addIgnore)
    ipcMain.removeHandler(GF.removeIgnore)
    ipcMain.removeHandler(GF.clearLog)
  }
}
