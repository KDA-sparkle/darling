import { BrowserWindow, ipcMain } from 'electron'
import { MW, MW_DEFAULT_CONFIG, MW_MAX_CAP, type MwAccountRef, type MwConfig, type MwLink, type MwLog, type MwProgress, type MwState } from '@shared/msgwiper'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
import MsgWiperDriver from './msgwiper.js'

const flog = moduleLog('msgwiper')
const MAX_LOGS = 80

interface StatusEvent {
  link: MwLink
  tag: string | null
  error: string | null
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: MwConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  run(): Promise<void>
  stop(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: MwLog) => void): void
  on(event: 'progress', cb: (p: MwProgress) => void): void
  on(event: 'running', cb: (r: boolean) => void): void
}

function cleanIds(arr: unknown): string[] {
  if (!Array.isArray(arr)) return []
  const out: string[] = []
  for (const raw of arr) {
    const s = String(raw ?? '').replace(/\D/g, '')
    if (s && !out.includes(s)) out.push(s)
  }
  return out.slice(0, 200)
}

function cleanDate(s: unknown): string {
  const v = String(s ?? '').trim()
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''
}

function sanitizeConfig(c: MwConfig): MwConfig {
  const next = { ...c }
  next.targetId = String(c.targetId ?? '').replace(/\D/g, '')
  next.whitelist = cleanIds(c.whitelist)
  next.beforeDate = cleanDate(c.beforeDate)
  next.afterDate = cleanDate(c.afterDate)
  if (next.scope !== 'channel' && next.scope !== 'server' && next.scope !== 'dms') next.scope = 'channel'
  next.maxDeletes = Math.max(1, Math.min(MW_MAX_CAP, Number(next.maxDeletes) || 1))
  return next
}

export function setupMsgWiper(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (hub rework, Option B): each account keeps its own settings.
  const store = createPerAccountStore<MwConfig>({
    module: 'msgwiper',
    defaults: { ...MW_DEFAULT_CONFIG },
    sanitize: sanitizeConfig
  })
  const currentId = (): string | null => store.getCurrentAccountId()

  // Progress and logs kept per account, so several accounts can wipe at once
  // (hub rework, Phase 3).
  const IDLE: MwProgress = { running: false, scanned: 0, deleted: 0, failed: 0, channelsDone: 0, channelsTotal: 0 }
  const progressByAcct = new Map<string, MwProgress>()
  const progressFor = (id: string | null): MwProgress => (id ? progressByAcct.get(id) ?? { ...IDLE } : { ...IDLE })
  const logsByAcct = new Map<string, MwLog[]>()
  const logsFor = (id: string | null): MwLog[] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): MwAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): MwState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as MwLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      config: store.getConfig(id),
      progress: progressFor(id),
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(MW.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (MsgWiperDriver as unknown as { new (): DriverLike })()
    driver.on('progress', (p) => {
      progressByAcct.set(id, p)
      sendIfSelected(id)
    })
    driver.on('running', (r) => {
      progressByAcct.set(id, { ...progressFor(id), running: r })
      sendIfSelected(id)
    })
    driver.on('log', (l) => {
      logsByAcct.set(id, [l, ...logsFor(id)].slice(0, MAX_LOGS))
      if (l.level === 'error') flog.error(l.text)
      else if (l.level === 'warn') flog.warn(l.text)
      else flog.info(l.text)
      sendIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<MwConfig>({
    id: 'msgwiper',
    nameKey: 'mod.msgwiper.name',
    store,
    createDriver,
    onAttach: (id, driver) => (driver as DriverLike).setConfig(store.getConfig(id)),
    onDispose: (id) => progressByAcct.delete(id),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(MW.getState, (): MwState => state())
  ipcMain.handle(MW.setAccount, (_e, id: string | null): MwState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(MW.connect, async (): Promise<MwState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(MW.disconnect, (): MwState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(MW.setConfig, (_e, patch: Partial<MwConfig>): MwState => {
    const id = currentId()
    store.patchConfig(id, patch || {})
    ;(multi.driverFor(id) as DriverLike | null)?.setConfig(store.getConfig(id))
    push()
    return state()
  })
  ipcMain.handle(MW.run, async (_e, confirmed?: { accountId: string | null; config: MwConfig }): Promise<MwState> => {
    const id = currentId()
    const driver = multi.driverFor(id) as DriverLike | null
    if (!id || !driver) return state()
    // the phone may have changed the settings while the dialog was open
    if (confirmed?.accountId !== id || JSON.stringify(confirmed.config) !== JSON.stringify(store.getConfig(id))) {
      logsByAcct.set(id, [{ level: 'error' as const, text: 'réglages différents de ceux confirmés : rien n’a été supprimé, relance.', at: Date.now() }, ...logsFor(id)].slice(0, MAX_LOGS))
      push()
      return state()
    }
    void driver.run()
    return state()
  })
  ipcMain.handle(MW.stop, (): MwState => {
    ;(multi.driverFor(currentId()) as DriverLike | null)?.stop()
    return state()
  })
  ipcMain.handle(MW.clearLog, (): MwState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    push()
    return state()
  })

  flog.info('module Message Wiper prêt (multi-comptes)')

  // Phone Link: the settings the phone can edit for one account.
  const stopRemoteSettings = registerRemoteSettings('msgwiper', {
    fields: [
      { kind: 'select', key: 'scope', label: 'Portée', labelEn: 'Scope', options: [{ value: 'channel', label: 'Un salon', labelEn: 'One channel' }, { value: 'server', label: 'Un serveur', labelEn: 'One server' }, { value: 'dms', label: 'Tous les MP', labelEn: 'All DMs' }] },
      { kind: 'text', key: 'targetId', label: 'ID du salon ou du serveur', labelEn: 'Channel or server ID', max: 25, placeholder: '123456789012345678' },
      { kind: 'text', key: 'beforeDate', label: 'Avant le (AAAA-MM-JJ, vide = sans limite)', labelEn: 'Before (YYYY-MM-DD, empty = no limit)', max: 10, placeholder: '2026-01-31' },
      { kind: 'text', key: 'afterDate', label: 'Après le (AAAA-MM-JJ, vide = sans limite)', labelEn: 'After (YYYY-MM-DD, empty = no limit)', max: 10, placeholder: '2025-01-01' },
      { kind: 'number', key: 'maxDeletes', label: 'Suppressions max', labelEn: 'Max deletions', min: 1, max: 100000, step: 1 },
      { kind: 'list', key: 'whitelist', label: 'Salons à ne jamais toucher (IDs)', labelEn: 'Channels never touched (IDs)', itemMax: 30, maxItems: 200, placeholder: 'ID du salon' }
    ],
    read: (accountId) => store.getConfig(accountId),
    apply: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: value } as Partial<MwConfig>)
      ;(multi.driverFor(accountId) as DriverLike | null)?.setConfig(store.getConfig(accountId))
      sendIfSelected(accountId)
    }
  })

  return () => {
    stopRemoteSettings()
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(MW.getState)
    ipcMain.removeHandler(MW.setAccount)
    ipcMain.removeHandler(MW.connect)
    ipcMain.removeHandler(MW.disconnect)
    ipcMain.removeHandler(MW.setConfig)
    ipcMain.removeHandler(MW.run)
    ipcMain.removeHandler(MW.stop)
    ipcMain.removeHandler(MW.clearLog)
  }
}
