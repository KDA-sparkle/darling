import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { DC, type DcAccountRef, type DcAction, type DcEntry, type DcLink, type DcLog, type DcState } from '@shared/dmcloser'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import DmCloserDriver from './closer.js'

const flog = moduleLog('dmcloser')
const MAX_LOGS = 80

interface StatusEvent {
  link: DcLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setEnabled(on: boolean): void
  setAction(action: DcAction): void
  setIds(ids: string[]): void
  resolveName(id: string): Promise<string | null>
  apply(userId: string, channel: null): Promise<boolean>
  disconnect(): void
  isOnline(): boolean
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'closed', cb: (c: { userId: string }) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

export function setupDmCloser(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'dmcloser')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let enabled = false
  let action: DcAction = 'close'
  let entries: DcEntry[] = []
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (typeof raw.enabled === 'boolean') enabled = raw.enabled
      if (raw.action === 'block' || raw.action === 'close') action = raw.action
      if (Array.isArray(raw.entries)) {
        entries = raw.entries
          .filter((e: unknown) => e && typeof (e as DcEntry).id === 'string')
          .map((e: DcEntry) => ({ id: e.id, username: e.username ?? null }))
      }
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId, enabled, action, entries }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (DmCloserDriver as unknown as { new (): DriverLike })()
  driver.setAction(action)
  driver.setIds(entries.map((e) => e.id))

  let link: DcLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let closed = 0
  let logs: DcLog[] = []

  const accounts = (): DcAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): DcState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    enabled,
    action,
    entries,
    closed,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(DC.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    push()
  })
  driver.on('closed', () => {
    closed += 1
    push()
  })
  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
    push()
  })

  // Shared connection: acquire / release the account's single selfbot login
  // through the hub, and appear as an on/off script in the Selfbot panel.
  const consumer = makeConsumer({
    id: 'dmcloser',
    nameKey: 'mod.dmcloser.name',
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
    // Panel toggle on = connect AND start closing; off = stop + disconnect.
    onActiveChange: (on) => {
      enabled = on
      save()
      driver.setEnabled(on)
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(DC.getState, (): DcState => state())
  ipcMain.handle(DC.setAccount, (_e, id: string | null): DcState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(DC.connect, async (): Promise<DcState> => {
    await consumer.connect()
    driver.setEnabled(enabled)
    return state()
  })
  ipcMain.handle(DC.disconnect, (): DcState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(DC.setEnabled, (_e, on: boolean): DcState => {
    enabled = !!on
    save()
    driver.setEnabled(enabled)
    push()
    return state()
  })
  ipcMain.handle(DC.setAction, (_e, a: DcAction): DcState => {
    action = a === 'block' ? 'block' : 'close'
    save()
    driver.setAction(action)
    push()
    return state()
  })
  ipcMain.handle(DC.addEntry, async (_e, userId: string): Promise<DcState> => {
    const id = String(userId || '').trim()
    if (id && /^[0-9]{15,20}$/.test(id) && !entries.some((x) => x.id === id)) {
      const username = await driver.resolveName(id)
      entries = [...entries, { id, username }]
      save()
      driver.setIds(entries.map((x) => x.id))
      push()
    }
    return state()
  })
  ipcMain.handle(DC.removeEntry, (_e, userId: string): DcState => {
    entries = entries.filter((x) => x.id !== String(userId))
    save()
    driver.setIds(entries.map((x) => x.id))
    push()
    return state()
  })
  ipcMain.handle(DC.closeNow, async (_e, userId: string): Promise<DcState> => {
    await driver.apply(String(userId), null)
    return state()
  })
  ipcMain.handle(DC.clearLog, (): DcState => {
    logs = []
    closed = 0
    return state()
  })

  flog.info('module Auto DM Closer prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(DC.getState)
    ipcMain.removeHandler(DC.setAccount)
    ipcMain.removeHandler(DC.connect)
    ipcMain.removeHandler(DC.disconnect)
    ipcMain.removeHandler(DC.setEnabled)
    ipcMain.removeHandler(DC.setAction)
    ipcMain.removeHandler(DC.addEntry)
    ipcMain.removeHandler(DC.removeEntry)
    ipcMain.removeHandler(DC.closeNow)
    ipcMain.removeHandler(DC.clearLog)
  }
}
