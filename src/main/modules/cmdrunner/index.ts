import { BrowserWindow, ipcMain } from 'electron'
import { CR, CR_DEFAULT_CONFIG, CR_INTERVAL_FLOOR, CR_MAX_COMMANDS, type CrAccountRef, type CrCommand, type CrConfig, type CrLink, type CrLog, type CrStat, type CrState } from '@shared/cmdrunner'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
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

function sanitizeConfig(c: CrConfig): CrConfig {
  const list = Array.isArray(c.commands) ? c.commands : []
  return { ...c, commands: list.map(sanitizeCommand).filter(Boolean).slice(0, CR_MAX_COMMANDS) as CrCommand[] }
}

export function setupCmdRunner(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config + enabled (hub rework, Option B): each account keeps its
  // own list of scheduled commands.
  const store = createPerAccountStore<CrConfig>({
    module: 'cmdrunner',
    defaults: { ...CR_DEFAULT_CONFIG, commands: [] },
    sanitize: sanitizeConfig
  })

  // Per-command send stats, kept per account in memory (reset on restart).
  const statsByAccount = new Map<string, Record<string, CrStat>>()
  const statsFor = (id: string | null): Record<string, CrStat> => (id ? statsByAccount.get(id) || {} : {})

  const driver = new (CmdRunnerDriver as unknown as { new (): DriverLike })()

  let link: CrLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: CrLog[] = []

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): CrAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  // Push the current account's config + enabled into the driver.
  const applyToDriver = (): void => {
    const id = currentId()
    driver.setConfig(store.getConfig(id))
    driver.setEnabled(store.getEnabled(id))
  }
  applyToDriver()

  const state = (): CrState => {
    const id = currentId()
    return {
      link,
      tag,
      error,
      accountId: id,
      accounts: accounts(),
      enabled: store.getEnabled(id),
      config: store.getConfig(id),
      stats: statsFor(id),
      logs
    }
  }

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
    const id = currentId()
    if (id) {
      const stats = statsFor(id)
      const prev = stats[s.id] || { sent: 0, lastAt: null }
      statsByAccount.set(id, { ...stats, [s.id]: { sent: prev.sent + 1, lastAt: s.at } })
    }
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
    getActivity: () => ({ count: Object.values(statsFor(currentId())).reduce((n, s) => n + (s.sent || 0), 0), labelKey: 'sbact.sent' }),
    driver,
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
      // Load the newly selected account's own commands into the driver.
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
      store.setEnabled(currentId(), on)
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
    driver.setEnabled(store.getEnabled(currentId()))
    return state()
  })
  ipcMain.handle(CR.disconnect, (): CrState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(CR.setEnabled, (_e, on: boolean): CrState => {
    store.setEnabled(currentId(), !!on)
    driver.setEnabled(!!on)
    push()
    return state()
  })
  ipcMain.handle(CR.setConfig, (_e, patch: Partial<CrConfig>): CrState => {
    const id = currentId()
    if (patch && Array.isArray(patch.commands)) {
      const next = store.patchConfig(id, { commands: patch.commands })
      // Drop stats for removed commands.
      if (id) {
        const live = new Set(next.commands.map((c) => c.id))
        statsByAccount.set(id, Object.fromEntries(Object.entries(statsFor(id)).filter(([k]) => live.has(k))))
      }
    }
    applyToDriver()
    push()
    return state()
  })
  ipcMain.handle(CR.clearLog, (): CrState => {
    logs = []
    push()
    return state()
  })

  flog.info('module Command Runner prêt (config par compte)')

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
