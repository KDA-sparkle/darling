import { BrowserWindow, ipcMain } from 'electron'
import {
  AD,
  AD_DEFAULT_CONFIG,
  type AdAccountRef,
  type AdConfig,
  type AdLink,
  type AdLog,
  type AdState
} from '@shared/autodelete'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { sbSettings } from '../../selfbot/settings'
import AutoDeleteDriver from './autodelete.js'

const flog = moduleLog('autodelete')
const MAX_LOGS = 80

interface StatusEvent {
  link: AdLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DeletedEvent {
  channelId: string
  preview: string
  seconds: number
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: AdConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'deleted', cb: (d: DeletedEvent) => void): void
  on(event: 'pending', cb: (n: number) => void): void
}

interface Activity {
  count: number
  logs: AdLog[]
}

export function setupAutoDelete(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (hub rework, Option B): each account keeps its own
  // auto-delete settings and its own deletion history.
  const store = createPerAccountStore<AdConfig>({
    module: 'autodelete',
    defaults: { ...AD_DEFAULT_CONFIG }
  })
  const currentId = (): string | null => store.getCurrentAccountId()

  // Activity, kept per account in memory (reset on restart).
  const activity = new Map<string, Activity>()
  const fresh = (): Activity => ({ count: 0, logs: [] })
  const actFor = (id: string | null): Activity => {
    if (!id) return fresh()
    let a = activity.get(id)
    if (!a) {
      a = fresh()
      activity.set(id, a)
    }
    return a
  }

  // Pending (scheduled-but-not-yet-deleted) count, per account.
  const pendingByAcct = new Map<string, number>()

  const accounts = (): AdAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): AdState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as AdLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      enabled: store.getEnabled(id),
      config: store.getConfig(id),
      deletedCount: actFor(id).count,
      pending: id ? pendingByAcct.get(id) ?? 0 : 0,
      logs: actFor(id).logs
    }
  }

  const send = (): void => {
    getWindow()?.webContents.send(AD.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) send()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (AutoDeleteDriver as unknown as { new (): DriverLike })()
    driver.on('deleted', (d) => {
      const a = actFor(id)
      a.count += 1
      a.logs = [{ channelId: d.channelId, preview: d.preview, seconds: d.seconds, at: d.at }, ...a.logs].slice(0, MAX_LOGS)
      sendIfSelected(id)
      multi.refresh()
    })
    driver.on('pending', (n) => {
      pendingByAcct.set(id, n)
      sendIfSelected(id)
    })
    driver.on('log', (l) => {
      if (l.level === 'error') flog.error(l.text)
      else if (l.level === 'warn') flog.warn(l.text)
      else flog.info(l.text)
    })
    return driver
  }

  const multi = makeMultiConsumer<AdConfig>({
    id: 'autodelete',
    nameKey: 'mod.autodelete.name',
    store,
    createDriver,
    onAttach: (id, driver) => (driver as DriverLike).setConfig(store.getConfig(id)),
    onActiveChange: (_id, driver, on) => (driver as DriverLike).setEnabled(on),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    },
    getActivity: (id) => ({ count: actFor(id).count, labelKey: 'sbact.deleted' })
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(AD.getState, (): AdState => state())
  ipcMain.handle(AD.setAccount, (_e, id: string | null): AdState => {
    store.setCurrentAccountId(id || null)
    send()
    return state()
  })
  ipcMain.handle(AD.connect, async (): Promise<AdState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(AD.disconnect, (): AdState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(AD.setEnabled, async (_e, on: boolean): Promise<AdState> => {
    await multi.setEnabledFor(currentId(), !!on)
    return state()
  })
  ipcMain.handle(AD.setConfig, (_e, patch: Partial<AdConfig>): AdState => {
    const next = store.patchConfig(currentId(), patch || {})
    const d = multi.driverFor(currentId()) as DriverLike | null
    if (d) d.setConfig(next)
    send()
    return state()
  })
  ipcMain.handle(AD.clearLog, (): AdState => {
    const a = actFor(currentId())
    a.logs = []
    a.count = 0
    send()
    return state()
  })

  flog.info('module Auto Delete prêt (multi-comptes)')

  // ---- Remote settings (phone): the scalar options only; lists stay on the PC page.
  sbSettings.register('autodelete', {
    fields: () => [
      { kind: 'number', key: 'seconds', label: 'Délai avant suppression (s, 0 = désactivé)', labelEn: 'Delete after (s, 0 = off)', min: 0, max: 86400, step: 1 },
      { kind: 'toggle', key: 'keepAttachments', label: 'Garder les messages avec pièce jointe', labelEn: 'Keep messages with attachments' }
    ],
    getValues: (accountId) => {
      const c = store.getConfig(accountId)
      return { seconds: c.seconds, keepAttachments: c.keepAttachments }
    },
    setValue: (accountId, key, value) => {
      const next = store.patchConfig(accountId, { [key]: value } as Partial<AdConfig>)
      ;(multi.driverFor(accountId) as DriverLike | null)?.setConfig(next)
      sendIfSelected(accountId)
    }
  })

  return () => {
    sbSettings.unregister('autodelete')
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(AD.getState)
    ipcMain.removeHandler(AD.setAccount)
    ipcMain.removeHandler(AD.connect)
    ipcMain.removeHandler(AD.disconnect)
    ipcMain.removeHandler(AD.setEnabled)
    ipcMain.removeHandler(AD.setConfig)
    ipcMain.removeHandler(AD.clearLog)
  }
}
