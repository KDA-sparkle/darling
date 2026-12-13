import { BrowserWindow, ipcMain } from 'electron'
import { HP, type HpAccountRef, type HpAction, type HpConfig, type HpIncident, type HpLink, type HpState } from '@shared/honeypot'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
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

  const driver = new (HoneypotDriver as unknown as { new (): DriverLike })()

  let link: HpLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: HpState['logs'] = []

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): HpAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const applyToDriver = (): void => {
    driver.setConfig(store.getConfig(currentId()))
  }
  applyToDriver()

  const state = (): HpState => {
    const id = currentId()
    const a = actFor(id)
    return {
      link,
      tag,
      error,
      accountId: id,
      accounts: accounts(),
      config: store.getConfig(id),
      incidents: a.incidents,
      triggered: a.triggered,
      actioned: a.actioned,
      logs
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(HP.event, state())
  }

  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('incident', (e) => {
    const a = actFor(currentId())
    a.incidents = [e, ...a.incidents].slice(0, MAX_INCIDENTS)
    a.triggered += 1
    if (e.ok && e.action !== 'log') a.actioned += 1
    push()
  })

  const consumer = makeConsumer({
    id: 'honeypot',
    nameKey: 'mod.honeypot.name',
    getActivity: () => ({ count: actFor(currentId()).triggered, labelKey: 'sbact.triggered' }),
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
    }
  })

  ipcMain.handle(HP.getState, (): HpState => state())
  ipcMain.handle(HP.setAccount, (_e, id: string | null): HpState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(HP.setConfig, (_e, patch: Partial<HpConfig>): HpState => {
    store.patchConfig(currentId(), patch || {})
    applyToDriver()
    return state()
  })
  ipcMain.handle(HP.connect, async (): Promise<HpState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(HP.disconnect, (): HpState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(HP.addChannel, (_e, channelId: string): HpState => {
    const id = cleanId(channelId)
    const cfg = store.getConfig(currentId())
    if (/^\d{5,25}$/.test(id) && !cfg.channels.includes(id)) {
      store.patchConfig(currentId(), { channels: [...cfg.channels, id] })
      applyToDriver()
    }
    return state()
  })
  ipcMain.handle(HP.removeChannel, (_e, channelId: string): HpState => {
    const id = String(channelId || '').trim()
    const cfg = store.getConfig(currentId())
    store.patchConfig(currentId(), { channels: cfg.channels.filter((c) => c !== id) })
    applyToDriver()
    return state()
  })
  ipcMain.handle(HP.test, async () => driver.test())
  ipcMain.handle(HP.clearIncidents, (): HpState => {
    const a = actFor(currentId())
    a.incidents = []
    a.triggered = 0
    a.actioned = 0
    return state()
  })
  ipcMain.handle(HP.clearLog, (): HpState => {
    logs = []
    return state()
  })

  flog.info('module Honeypot prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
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
