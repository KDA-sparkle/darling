import { BrowserWindow, ipcMain } from 'electron'
import { GF, type GfAccountRef, type GfConfig, type GfLink, type GfState } from '@shared/gifforward'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { sbSettings } from '../../selfbot/settings'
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

  // Live counter + logs, per account in memory.
  const forwarded = new Map<string, number>()
  const logsByAcct = new Map<string, GfState['logs']>()
  const logsFor = (id: string | null): GfState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): GfAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): GfState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as GfLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      config: store.getConfig(id),
      forwarded: id ? forwarded.get(id) ?? 0 : 0,
      logs: logsFor(id)
    }
  }

  const send = (): void => {
    getWindow()?.webContents.send(GF.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) send()
  }
  const applyLive = (id: string | null): void => {
    const d = multi.driverFor(id) as DriverLike | null
    if (d) d.setConfig(store.getConfig(id))
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (GifForwardDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      sendIfSelected(id)
    })
    driver.on('count', () => {
      forwarded.set(id, (forwarded.get(id) ?? 0) + 1)
      sendIfSelected(id)
      multi.refresh()
    })
    return driver
  }

  const multi = makeMultiConsumer<GfConfig>({
    id: 'gifforward',
    nameKey: 'mod.gifforward.name',
    store,
    createDriver,
    // config.enabled is the driver's source of truth: keep it true while running.
    onAttach: (id, driver) => (driver as DriverLike).setConfig({ ...store.getConfig(id), enabled: true }),
    onActiveChange: (id, driver, on) => {
      store.patchConfig(id, { enabled: on })
      ;(driver as DriverLike).setConfig(store.getConfig(id))
    },
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    },
    getActivity: (id) => ({ count: forwarded.get(id) ?? 0, labelKey: 'sbact.forwarded' })
  })

  void multi.resumeSaved()

  ipcMain.handle(GF.getState, (): GfState => state())
  ipcMain.handle(GF.setAccount, (_e, id: string | null): GfState => {
    store.setCurrentAccountId(id || null)
    send()
    return state()
  })
  ipcMain.handle(GF.setConfig, async (_e, patch: Partial<GfConfig>): Promise<GfState> => {
    const id = currentId()
    const cfg = store.patchConfig(id, patch || {})
    // Toggling enabled starts/stops this account's forwarder; other changes just
    // update the live driver.
    if (patch && 'enabled' in patch) {
      await multi.setEnabledFor(id, cfg.enabled !== false)
    } else {
      applyLive(id)
    }
    return state()
  })
  ipcMain.handle(GF.connect, async (): Promise<GfState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(GF.disconnect, (): GfState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(GF.addIgnore, (_e, channelId: string): GfState => {
    const id = String(channelId || '').trim()
    const cfg = store.getConfig(currentId())
    if (/^\d{5,25}$/.test(id) && !cfg.ignoredChannelIds.includes(id)) {
      store.patchConfig(currentId(), { ignoredChannelIds: [...cfg.ignoredChannelIds, id] })
      applyLive(currentId())
    }
    return state()
  })
  ipcMain.handle(GF.removeIgnore, (_e, channelId: string): GfState => {
    const id = String(channelId || '').trim()
    const cfg = store.getConfig(currentId())
    store.patchConfig(currentId(), { ignoredChannelIds: cfg.ignoredChannelIds.filter((c) => c !== id) })
    applyLive(currentId())
    return state()
  })
  ipcMain.handle(GF.clearLog, (): GfState => {
    logsByAcct.set(currentId() ?? '', [])
    send()
    return state()
  })

  flog.info('module GIF Forwarder prêt (multi-comptes)')

  // ---- Remote settings (phone): scalar options and plain string lists.
  sbSettings.register('gifforward', {
    fields: () => [
      { kind: 'text', key: 'forwardChannelId', label: 'Salon où transférer (ID)', labelEn: 'Forward to channel (ID)', max: 25 },
      { kind: 'toggle', key: 'includeAttachments', label: 'Inclure les pièces jointes', labelEn: 'Include attachments' },
      { kind: 'toggle', key: 'includeSource', label: 'Indiquer la source', labelEn: 'Show the source' },
      { kind: 'list', key: 'ignoredChannelIds', label: 'Salons ignorés (ID)', labelEn: 'Ignored channels (ID)', itemMax: 25, maxItems: 200, placeholder: 'ID du salon' }
    ],
    getValues: (accountId) => {
      const c = store.getConfig(accountId)
      return { forwardChannelId: c.forwardChannelId, includeAttachments: c.includeAttachments, includeSource: c.includeSource, ignoredChannelIds: c.ignoredChannelIds }
    },
    setValue: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: value } as Partial<GfConfig>)
      applyLive(accountId)
      sendIfSelected(accountId)
    }
  })

  return () => {
    sbSettings.unregister('gifforward')
    try {
      multi.dispose()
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
