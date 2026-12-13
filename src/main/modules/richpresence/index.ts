import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import {
  PR,
  PR_DEFAULT_CONFIG,
  type PrAccountRef,
  type PrConfig,
  type PrLink,
  type PrLog,
  type PrState
} from '@shared/richpresence'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import PresenceDriver from './presence.js'

const flog = moduleLog('richpresence')
const MAX_LOGS = 60

interface StatusEvent {
  link: PrLink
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
  setConfig(config: PrConfig): void
  apply(config: PrConfig): Promise<void>
  disconnect(): void
  isOnline(): boolean
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

export function setupRichPresence(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'richpresence')
  const file = join(dir, 'config.json')

  // Legacy file was the PrConfig itself ({ accountId, enabled, name, ... }), so
  // the store's own migration (which looks for a `config` key) would drop it:
  // read it first and seed it onto its account.
  let legacy: { id: string; enabled: boolean; config: PrConfig } | null = null
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (raw && typeof raw === 'object' && !raw.accounts && typeof raw.accountId === 'string') {
        legacy = { id: raw.accountId, enabled: raw.enabled === true, config: { ...PR_DEFAULT_CONFIG, ...raw } }
      }
    }
  } catch (err) {
    flog.warn(`config illisible, valeurs par défaut : ${(err as Error).message}`)
  }

  // Per-account config + enabled (hub rework, Option B): each account keeps its
  // own presence (name, type, url, images...) and its own on/off flag. Inside
  // the stored config, accountId/enabled are ignored: the store owns those.
  const store = createPerAccountStore<PrConfig>({
    module: 'richpresence',
    defaults: { ...PR_DEFAULT_CONFIG }
  })
  if (legacy) {
    store.setConfig(legacy.id, legacy.config)
    store.setEnabled(legacy.id, legacy.enabled)
    flog.info('ancienne présence reprise sur son compte')
  }

  const currentId = (): string | null => store.getCurrentAccountId()
  // The current account's config, with accountId/enabled filled from the store.
  const cfgFor = (id: string | null): PrConfig => ({ ...store.getConfig(id), accountId: id, enabled: store.getEnabled(id) })

  const driver = new (PresenceDriver as unknown as { new (): DriverLike })()
  // Seed the driver with the saved config so the hub can apply the presence the
  // moment the shared client is acquired (useClient applies this.config).
  const applyToDriver = (): void => {
    driver.setConfig(cfgFor(currentId()))
  }
  applyToDriver()

  let link: PrLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: PrLog[] = []

  const accounts = (): PrAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): PrState => ({
    encryptionOk: true,
    link,
    tag,
    error,
    config: cfgFor(currentId()),
    accounts: accounts(),
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(PR.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    // Mirror the connection lifecycle to the file log so it can be diagnosed
    // after the fact (the in-app console is cleared when the window closes).
    if (s.link === 'online') flog.info(`présence en ligne : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`présence en erreur : ${s.error ?? '?'}`)
    else if (s.link === 'connecting') flog.info('connexion de la présence en cours')
    else if (s.link === 'offline') flog.info('présence hors ligne')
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
    id: 'richpresence',
    nameKey: 'mod.richpresence.name',
    driver,
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
      // Load the newly selected account's own presence into the driver.
      applyToDriver()
    },
    onStatus: (l, tg, err) => {
      link = l
      tag = tg
      error = err
      if (l === 'online') flog.info(`présence en ligne : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`présence en erreur : ${err ?? '?'}`)
      else if (l === 'connecting') flog.info('connexion de la présence en cours')
      else if (l === 'offline') flog.info('présence hors ligne')
      push()
    },
    onActiveChange: (on) => {
      store.setEnabled(currentId(), on)
      applyToDriver()
      push()
    }
  })

  // ---- auto-start on launch when enabled ------------------------------------
  if (currentId() && store.getEnabled(currentId())) {
    flog.info('auto-démarrage de la présence au lancement')
    void consumer.connect()
  }

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(PR.getState, (): PrState => state())

  ipcMain.handle(PR.setConfig, async (_e, patch: Partial<PrConfig>): Promise<PrState> => {
    const p = patch || {}
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { accountId: _acc, enabled: _on, ...fields } = p
    const accountChanged = 'accountId' in p && (p.accountId || null) !== currentId()
    if (accountChanged) {
      // Move the presence onto the newly chosen account (loads its own config).
      consumer.setAccount(p.accountId || null)
    }
    const id = currentId()
    const wasEnabled = store.getEnabled(id)
    if (Object.keys(fields).length) store.patchConfig(id, fields)
    if ('enabled' in p) store.setEnabled(id, !!p.enabled)
    applyToDriver()
    // The "activé" toggle is a real on/off switch, not just an auto-start flag.
    if ('enabled' in p && !!p.enabled !== wasEnabled) {
      if (p.enabled) {
        flog.info('présence activée via l’interrupteur, démarrage')
        if (!driver.isOnline()) await consumer.connect()
      } else {
        consumer.disconnect()
        flog.info('présence désactivée via l’interrupteur')
      }
    } else if (!accountChanged && driver.isOnline()) {
      // Live-apply field edits (name, type, url…) without reconnecting.
      await driver.apply(cfgFor(id))
    }
    return state()
  })

  ipcMain.handle(PR.start, async (): Promise<PrState> => {
    await consumer.connect()
    return state()
  })

  ipcMain.handle(PR.stop, (): PrState => {
    consumer.disconnect()
    return state()
  })

  ipcMain.handle(PR.clearLogs, (): PrState => {
    logs = []
    return state()
  })

  flog.info(
    `module Présence prêt (config par compte), ${store.getEnabled(currentId()) ? 'activé' : 'désactivé'}${
      currentId() ? '' : ' (aucun compte)'
    }`
  )

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(PR.getState)
    ipcMain.removeHandler(PR.setConfig)
    ipcMain.removeHandler(PR.start)
    ipcMain.removeHandler(PR.stop)
    ipcMain.removeHandler(PR.clearLogs)
  }
}
