import { BrowserWindow, ipcMain } from 'electron'
import { GF, type GfAccountRef, type GfConfig, type GfLink, type GfState } from '@shared/gifforward'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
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

function cleanIdList(arr: unknown): string[] {
  const out: string[] = []
  if (Array.isArray(arr)) {
    for (const raw of arr) {
      const id = String(raw ?? '').trim()
      if (/^\d{5,25}$/.test(id) && !out.includes(id)) out.push(id)
    }
  }
  return out.slice(0, 200)
}

function sanitize(c: GfConfig): GfConfig {
  const fwd = String(c.forwardChannelId ?? '').replace(/[<#>]/g, '').trim()
  return {
    enabled: c.enabled !== false,
    forwardChannelId: /^\d{5,25}$/.test(fwd) ? fwd : '',
    includeAttachments: c.includeAttachments !== false,
    includeSource: c.includeSource !== false,
    ignoredChannelIds: cleanIdList(c.ignoredChannelIds)
  }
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
  // Per-account config + activity (hub rework, Option B).
  const store = createPerAccountStore<GfConfig>({
    module: 'gifforward',
    defaults: { ...DEFAULT_CONFIG },
    sanitize
  })

  // Live counter, per account in memory.
  const forwarded = new Map<string, number>()

  const driver = new (GifForwardDriver as unknown as { new (): DriverLike })()

  let link: GfLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: GfState['logs'] = []

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): GfAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const applyToDriver = (): void => {
    driver.setConfig(store.getConfig(currentId()))
  }
  // config.enabled stays the driver's source of truth; mirror it into the store
  // flag so the hub's per-account view matches (and catch up old files).
  const id0 = currentId()
  if (id0) store.setEnabled(id0, store.getConfig(id0).enabled !== false)
  applyToDriver()

  const state = (): GfState => {
    const id = currentId()
    return { link, tag, error, accountId: id, accounts: accounts(), config: store.getConfig(id), forwarded: id ? forwarded.get(id) ?? 0 : 0, logs }
  }

  const push = (): void => {
    getWindow()?.webContents.send(GF.event, state())
  }

  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('count', () => {
    const id = currentId()
    if (id) forwarded.set(id, (forwarded.get(id) ?? 0) + 1)
    push()
  })

  // Shared connection through the hub (one login per account for all features).
  const consumer = makeConsumer({
    id: 'gifforward',
    nameKey: 'mod.gifforward.name',
    getActivity: () => ({ count: forwarded.get(currentId() ?? '') ?? 0, labelKey: 'sbact.forwarded' }),
    driver,
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
      applyToDriver()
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
      const id = currentId()
      store.patchConfig(id, { enabled: on })
      store.setEnabled(id, on)
      applyToDriver()
      push()
    }
  })

  ipcMain.handle(GF.getState, (): GfState => state())
  ipcMain.handle(GF.setAccount, (_e, id: string | null): GfState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(GF.setConfig, (_e, patch: Partial<GfConfig>): GfState => {
    const id = currentId()
    const cfg = store.patchConfig(id, patch || {})
    store.setEnabled(id, cfg.enabled !== false)
    applyToDriver()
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
    const cfg = store.getConfig(currentId())
    if (/^\d{5,25}$/.test(id) && !cfg.ignoredChannelIds.includes(id)) {
      store.patchConfig(currentId(), { ignoredChannelIds: [...cfg.ignoredChannelIds, id] })
      applyToDriver()
    }
    return state()
  })
  ipcMain.handle(GF.removeIgnore, (_e, channelId: string): GfState => {
    const id = String(channelId || '').trim()
    const cfg = store.getConfig(currentId())
    store.patchConfig(currentId(), { ignoredChannelIds: cfg.ignoredChannelIds.filter((c) => c !== id) })
    applyToDriver()
    return state()
  })
  ipcMain.handle(GF.clearLog, (): GfState => {
    logs = []
    return state()
  })

  flog.info('module GIF Forwarder prêt (config par compte)')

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
