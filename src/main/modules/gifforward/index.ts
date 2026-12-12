import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { GF, type GfAccountRef, type GfConfig, type GfLink, type GfState } from '@shared/gifforward'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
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

interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(patch: Partial<GfConfig>): void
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

  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('count', () => {
    forwarded += 1
    push()
  })

  // Shared connection through the hub (one login per account for all features).
  const consumer = makeConsumer({
    id: 'gifforward',
    nameKey: 'mod.gifforward.name',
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
    }
  })

  ipcMain.handle(GF.getState, (): GfState => state())
  ipcMain.handle(GF.setAccount, (_e, id: string | null): GfState => {
    consumer.setAccount(id || null)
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
    await consumer.connect()
    return state()
  })
  ipcMain.handle(GF.disconnect, (): GfState => {
    consumer.disconnect()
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
      consumer.dispose()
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
