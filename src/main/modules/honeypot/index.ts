import { BrowserWindow, ipcMain } from 'electron'
import { HP, type HpAccountRef, type HpAction, type HpConfig, type HpIncident, type HpLink, type HpState } from '@shared/honeypot'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { sbSettings } from '../../selfbot/settings'
import HoneypotDriver from './trap.js'

const flog = moduleLog('honeypot')
const MAX_LOGS = 60
const MAX_INCIDENTS = 80

const DEFAULT_CONFIG: HpConfig = {
  webhookUrl: '',
  channels: [],
  action: 'log',
  timeoutMinutes: 60,
  whitelistUsers: [],
  whitelistRoles: [],
  ignoreAdmins: true
}

const ACTIONS: HpAction[] = ['log', 'delete', 'timeout', 'kick', 'ban']

function cleanId(raw: string): string {
  return String(raw || '').replace(/[<@!#&>]/g, '').trim()
}

function cleanIdList(arr: unknown): string[] {
  const out: string[] = []
  if (Array.isArray(arr)) {
    for (const raw of arr) {
      const id = cleanId(String(raw ?? ''))
      if (/^\d{5,25}$/.test(id) && !out.includes(id)) out.push(id)
    }
  }
  return out.slice(0, 200)
}

function sanitize(c: HpConfig): HpConfig {
  return {
    webhookUrl: typeof c.webhookUrl === 'string' ? c.webhookUrl.trim() : '',
    channels: cleanIdList(c.channels),
    action: ACTIONS.includes(c.action) ? c.action : 'log',
    timeoutMinutes: Math.max(1, Math.min(10080, Number(c.timeoutMinutes) || 60)),
    whitelistUsers: cleanIdList(c.whitelistUsers),
    whitelistRoles: cleanIdList(c.whitelistRoles),
    ignoreAdmins: c.ignoreAdmins !== false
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
  setConfig(patch: Partial<HpConfig>): void
  test(): Promise<{ ok: boolean; error?: string }>
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'incident', cb: (e: HpIncident) => void): void
}

interface Activity {
  incidents: HpIncident[]
  triggered: number
  actioned: number
}

export function setupHoneypot(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config + incidents (hub rework, Option B).
  const store = createPerAccountStore<HpConfig>({
    module: 'honeypot',
    defaults: { ...DEFAULT_CONFIG },
    sanitize
  })

  const activity = new Map<string, Activity>()
  const actFor = (id: string | null): Activity => {
    if (!id) return { incidents: [], triggered: 0, actioned: 0 }
    let a = activity.get(id)
    if (!a) {
      a = { incidents: [], triggered: 0, actioned: 0 }
      activity.set(id, a)
    }
    return a
  }

  const logsByAcct = new Map<string, HpState['logs']>()
  const logsFor = (id: string | null): HpState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): HpAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): HpState => {
    const id = currentId()
    const a = actFor(id)
    const st = multi.statusFor(id)
    return {
      link: st.link as HpLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      config: store.getConfig(id),
      incidents: a.incidents,
      triggered: a.triggered,
      actioned: a.actioned,
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(HP.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (HoneypotDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      sendIfSelected(id)
    })
    driver.on('incident', (e) => {
      const a = actFor(id)
      a.incidents = [e, ...a.incidents].slice(0, MAX_INCIDENTS)
      a.triggered += 1
      if (e.ok && e.action !== 'log') a.actioned += 1
      sendIfSelected(id)
      multi.refresh()
    })
    return driver
  }

  const multi = makeMultiConsumer<HpConfig>({
    id: 'honeypot',
    nameKey: 'mod.honeypot.name',
    store,
    createDriver,
    onAttach: (id, driver) => (driver as DriverLike).setConfig(store.getConfig(id)),
    getActivity: (id) => ({ count: actFor(id).triggered, labelKey: 'sbact.triggered' }),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  const applyConfig = (id: string | null): void => {
    ;(multi.driverFor(id) as DriverLike | null)?.setConfig(store.getConfig(id))
  }

  ipcMain.handle(HP.getState, (): HpState => state())
  ipcMain.handle(HP.setAccount, (_e, id: string | null): HpState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(HP.setConfig, (_e, patch: Partial<HpConfig>): HpState => {
    const id = currentId()
    store.patchConfig(id, patch || {})
    applyConfig(id)
    return state()
  })
  ipcMain.handle(HP.connect, async (): Promise<HpState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(HP.disconnect, (): HpState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(HP.addChannel, (_e, channelId: string): HpState => {
    const cur = currentId()
    const id = cleanId(channelId)
    const cfg = store.getConfig(cur)
    if (/^\d{5,25}$/.test(id) && !cfg.channels.includes(id)) {
      store.patchConfig(cur, { channels: [...cfg.channels, id] })
      applyConfig(cur)
    }
    return state()
  })
  ipcMain.handle(HP.removeChannel, (_e, channelId: string): HpState => {
    const cur = currentId()
    const id = String(channelId || '').trim()
    const cfg = store.getConfig(cur)
    store.patchConfig(cur, { channels: cfg.channels.filter((c) => c !== id) })
    applyConfig(cur)
    return state()
  })
  ipcMain.handle(HP.test, async () => {
    const d = multi.driverFor(currentId()) as DriverLike | null
    if (!d) return { ok: false, error: 'compte-hors-ligne' }
    return d.test()
  })
  ipcMain.handle(HP.clearIncidents, (): HpState => {
    const a = actFor(currentId())
    a.incidents = []
    a.triggered = 0
    a.actioned = 0
    return state()
  })
  ipcMain.handle(HP.clearLog, (): HpState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    return state()
  })

  void multi.resumeSaved()

  flog.info('module Honeypot prêt (multi-comptes)')

  // ---- Remote settings (phone): scalar options and plain string lists.
  sbSettings.register('honeypot', {
    fields: () => [
      { kind: 'text', key: 'webhookUrl', label: 'URL du webhook', labelEn: 'Webhook URL', max: 200 },
      { kind: 'select', key: 'action', label: 'Sanction', labelEn: 'Action', options: [{ value: 'log', label: 'Journaliser seulement', labelEn: 'Log only' }, { value: 'delete', label: 'Supprimer le message', labelEn: 'Delete the message' }, { value: 'timeout', label: 'Exclure temporairement', labelEn: 'Timeout' }, { value: 'kick', label: 'Expulser', labelEn: 'Kick' }, { value: 'ban', label: 'Bannir', labelEn: 'Ban' }] },
      { kind: 'number', key: 'timeoutMinutes', label: 'Durée de l’exclusion (min)', labelEn: 'Timeout length (min)', min: 1, max: 10080, step: 1 },
      { kind: 'toggle', key: 'ignoreAdmins', label: 'Ignorer les admins', labelEn: 'Ignore admins' },
      { kind: 'list', key: 'channels', label: 'Salons pièges (ID)', labelEn: 'Trap channels (ID)', itemMax: 25, maxItems: 200, placeholder: 'ID du salon' },
      { kind: 'list', key: 'whitelistUsers', label: 'Membres épargnés (ID)', labelEn: 'Spared members (ID)', itemMax: 25, maxItems: 200, placeholder: 'ID du membre' },
      { kind: 'list', key: 'whitelistRoles', label: 'Rôles épargnés (ID)', labelEn: 'Spared roles (ID)', itemMax: 25, maxItems: 200, placeholder: 'ID du rôle' }
    ],
    getValues: (accountId) => {
      const c = store.getConfig(accountId)
      return { webhookUrl: c.webhookUrl, action: c.action, timeoutMinutes: c.timeoutMinutes, ignoreAdmins: c.ignoreAdmins, channels: c.channels, whitelistUsers: c.whitelistUsers, whitelistRoles: c.whitelistRoles }
    },
    setValue: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: value } as Partial<HpConfig>)
      applyConfig(accountId)
      sendIfSelected(accountId)
    }
  })

  return () => {
    sbSettings.unregister('honeypot')
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(HP.getState)
    ipcMain.removeHandler(HP.setAccount)
    ipcMain.removeHandler(HP.setConfig)
    ipcMain.removeHandler(HP.connect)
    ipcMain.removeHandler(HP.disconnect)
    ipcMain.removeHandler(HP.addChannel)
    ipcMain.removeHandler(HP.removeChannel)
    ipcMain.removeHandler(HP.test)
    ipcMain.removeHandler(HP.clearIncidents)
    ipcMain.removeHandler(HP.clearLog)
  }
}
