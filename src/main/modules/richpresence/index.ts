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
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
import { dynValues } from '../../dynvalues/engine'
import PresenceDriver from './presence.js'

const flog = moduleLog('richpresence')
const MAX_LOGS = 60
// Text fields that may hold {dynamic_values} (time, rotating values, lyrics...).
const TEXT_FIELDS = ['name', 'details', 'state', 'largeText', 'smallText', 'button1Text', 'button2Text'] as const
// Discord rate-limits presence updates: re-apply a changed dynamic text at most
// this often, so a fast value (lyrics) skips lines rather than getting throttled.
const DYN_REFRESH_MS = 15000
// Discord caps activity strings at 128 chars.
const MAX_FIELD_LEN = 128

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
  apply(config: PrConfig, quiet?: boolean): Promise<void>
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

  // The config actually sent to Discord: every {key} replaced by its live text.
  const resolved = (c: PrConfig): PrConfig => {
    const out = { ...c }
    for (const f of TEXT_FIELDS) out[f] = dynValues.resolve(c[f]).slice(0, MAX_FIELD_LEN)
    return out
  }
  const signature = (c: PrConfig): string => JSON.stringify(TEXT_FIELDS.map((f) => c[f]))
  // Last applied dynamic-text signature, per account.
  const lastSigByAcct = new Map<string, string>()
  // "Local time" timer: the calendar day each account last applied, so we
  // re-apply once after midnight (otherwise the clock would read 24:xx, 25:xx…).
  const lastDayByAcct = new Map<string, number>()
  const dayNow = (): number => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d.getTime()
  }

  // Logs kept per account (hub rework, Phase 3): every enabled account runs its
  // own presence on its own login at the same time.
  const logsByAcct = new Map<string, PrLog[]>()
  const logsFor = (id: string | null): PrLog[] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): PrAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): PrState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      encryptionOk: true,
      link: st.link as PrLink,
      tag: st.tag,
      error: st.error,
      config: cfgFor(id),
      accounts: accounts(),
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(PR.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (PresenceDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      if (l.level === 'error') flog.error(l.text)
      else if (l.level === 'warn') flog.warn(l.text)
      else flog.info(l.text)
      sendIfSelected(id)
    })
    return driver
  }

  // Shared connections: run the presence on every enabled account at once
  // through the hub, and appear as an on/off script in the Selfbot panel.
  const multi = makeMultiConsumer<PrConfig>({
    id: 'richpresence',
    nameKey: 'mod.richpresence.name',
    store,
    createDriver,
    // Seed the account's presence so the hub applies it the moment the shared
    // client is acquired (useClient applies this.config).
    onAttach: (id, driver) => {
      const r = resolved(cfgFor(id))
      lastSigByAcct.set(id, signature(r))
      ;(driver as DriverLike).setConfig(r)
    },
    onDispose: (id) => {
      lastSigByAcct.delete(id)
      lastDayByAcct.delete(id)
    },
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`présence en ligne : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`présence en erreur : ${err ?? '?'}`)
      else if (l === 'connecting') flog.info('connexion de la présence en cours')
      else if (l === 'offline') flog.info('présence hors ligne')
      sendIfSelected(id)
    }
  })

  // Dynamic values: for each connected account, re-apply only when a {key} in
  // its presence changed its text (and once a day for a local-time timer).
  const dynTimer = setInterval(() => {
    for (const id of store.accountIds()) {
      if (!multi.isActiveFor(id)) continue
      const d = multi.driverFor(id) as DriverLike | null
      if (!d || !d.isOnline()) continue
      const c = cfgFor(id)
      // Roll the local-time clock over at midnight.
      if (c.timerMode === 'localtime') {
        const today = dayNow()
        if (lastDayByAcct.get(id) !== today) {
          lastDayByAcct.set(id, today)
          const r = resolved(c)
          lastSigByAcct.set(id, signature(r))
          d.setConfig(r)
          void d.apply(r, true)
          continue
        }
      }
      if (!TEXT_FIELDS.some((f) => dynValues.hasTokens(c[f]))) continue
      const r = resolved(c)
      const sig = signature(r)
      if (sig === lastSigByAcct.get(id)) continue
      lastSigByAcct.set(id, sig)
      d.setConfig(r)
      void d.apply(r, true)
    }
  }, DYN_REFRESH_MS)

  // ---- auto-start on launch for every enabled account -----------------------
  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(PR.getState, (): PrState => state())

  ipcMain.handle(PR.setConfig, async (_e, patch: Partial<PrConfig>): Promise<PrState> => {
    const p = patch || {}
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { accountId: _acc, enabled: _on, ...fields } = p
    const accountChanged = 'accountId' in p && (p.accountId || null) !== currentId()
    if (accountChanged) {
      // View-only switch: the other accounts keep running.
      store.setCurrentAccountId(p.accountId || null)
    }
    const id = currentId()
    if (Object.keys(fields).length) store.patchConfig(id, fields)
    // The "activé" toggle is a real on/off switch: start or stop this account.
    if ('enabled' in p) {
      await multi.setEnabledFor(id, !!p.enabled)
    } else if (!accountChanged) {
      // Live-apply field edits (name, type, url…) without reconnecting.
      const d = multi.driverFor(id) as DriverLike | null
      if (d && d.isOnline()) {
        const r = resolved(cfgFor(id))
        lastSigByAcct.set(id ?? '', signature(r))
        d.setConfig(r)
        await d.apply(r)
      }
    }
    return state()
  })

  ipcMain.handle(PR.start, async (): Promise<PrState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })

  ipcMain.handle(PR.stop, (): PrState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })

  ipcMain.handle(PR.clearLogs, (): PrState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    return state()
  })

  // ---- Remote settings (phone): the scalar presence fields, per account. The
  // custom timer dates (timerStart/timerEnd) stay on the PC page (date pickers),
  // as do the on/off toggle and account choice (handled by the Selfbot panel).
  const applyPrField = async (accountId: string, key: string, value: PrConfig[keyof PrConfig]): Promise<void> => {
    store.patchConfig(accountId, { [key]: value } as Partial<PrConfig>)
    const d = multi.driverFor(accountId) as DriverLike | null
    if (d && d.isOnline()) {
      const r = resolved(cfgFor(accountId))
      lastSigByAcct.set(accountId ?? '', signature(r))
      d.setConfig(r)
      await d.apply(r)
    }
    sendIfSelected(accountId)
  }
  const unregisterRemote = registerRemoteSettings('richpresence', {
    fields: [
      {
        kind: 'select',
        key: 'type',
        label: 'Type d’activité',
        labelEn: 'Activity type',
        options: [
          { value: 'PLAYING', label: 'Joue à', labelEn: 'Playing' },
          { value: 'STREAMING', label: 'Diffuse', labelEn: 'Streaming' },
          { value: 'LISTENING', label: 'Écoute', labelEn: 'Listening' },
          { value: 'WATCHING', label: 'Regarde', labelEn: 'Watching' },
          { value: 'COMPETING', label: 'Participe à', labelEn: 'Competing' }
        ]
      },
      { kind: 'text', key: 'name', label: 'Nom / titre', labelEn: 'Name / title', max: 128 },
      { kind: 'text', key: 'url', label: 'URL (pour Diffuse)', labelEn: 'URL (for Streaming)', max: 200 },
      { kind: 'text', key: 'details', label: 'Détails (2e ligne)', labelEn: 'Details (2nd line)', max: 128 },
      { kind: 'text', key: 'state', label: 'État (3e ligne)', labelEn: 'State (3rd line)', max: 128 },
      {
        kind: 'select',
        key: 'status',
        label: 'Statut',
        labelEn: 'Status',
        options: [
          { value: 'online', label: 'En ligne', labelEn: 'Online' },
          { value: 'idle', label: 'Absent', labelEn: 'Idle' },
          { value: 'dnd', label: 'Ne pas déranger', labelEn: 'Do not disturb' },
          { value: 'invisible', label: 'Invisible', labelEn: 'Invisible' }
        ]
      },
      {
        kind: 'select',
        key: 'timerMode',
        label: 'Minuteur',
        labelEn: 'Timer',
        hint: 'Chrono affiché sur la carte',
        hintEn: 'Elapsed timer shown on the card',
        options: [
          { value: 'off', label: 'Aucun', labelEn: 'None' },
          { value: 'connection', label: 'Depuis la connexion', labelEn: 'Since connection' },
          { value: 'presence', label: 'Depuis l’application de la présence', labelEn: 'Since presence applied' },
          { value: 'app', label: 'Depuis le lancement de l’app', labelEn: 'Since app launch' },
          { value: 'localtime', label: 'Heure locale', labelEn: 'Local time' },
          { value: 'custom', label: 'Dates manuelles (réglées sur PC)', labelEn: 'Manual dates (set on PC)' }
        ]
      },
      { kind: 'text', key: 'applicationId', label: 'ID d’application', labelEn: 'Application id', max: 40 },
      { kind: 'text', key: 'largeImage', label: 'Grande image (URL ou clé)', labelEn: 'Large image (URL or key)', max: 256 },
      { kind: 'text', key: 'largeText', label: 'Texte de la grande image', labelEn: 'Large image text', max: 128 },
      { kind: 'text', key: 'smallImage', label: 'Petite image (URL ou clé)', labelEn: 'Small image (URL or key)', max: 256 },
      { kind: 'text', key: 'smallText', label: 'Texte de la petite image', labelEn: 'Small image text', max: 128 },
      { kind: 'number', key: 'partyCurrent', label: 'Groupe : actuel', labelEn: 'Party: current', min: 0, max: 1000, step: 1 },
      { kind: 'number', key: 'partyMax', label: 'Groupe : max', labelEn: 'Party: max', min: 0, max: 1000, step: 1 },
      { kind: 'text', key: 'button1Text', label: 'Bouton 1 : texte', labelEn: 'Button 1: text', max: 32 },
      { kind: 'text', key: 'button1Url', label: 'Bouton 1 : URL', labelEn: 'Button 1: URL', max: 200 },
      { kind: 'text', key: 'button2Text', label: 'Bouton 2 : texte', labelEn: 'Button 2: text', max: 32 },
      { kind: 'text', key: 'button2Url', label: 'Bouton 2 : URL', labelEn: 'Button 2: URL', max: 200 }
    ],
    read: (accountId) => store.getConfig(accountId),
    apply: (accountId, key, value) => applyPrField(accountId, key, value as PrConfig[keyof PrConfig])
  })

  flog.info('module Présence prêt (multi-comptes)')

  return () => {
    clearInterval(dynTimer)
    unregisterRemote()
    try {
      multi.dispose()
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
