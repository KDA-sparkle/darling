import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { IDC, IDC_DEFAULT_CONFIG, type IdcAccountRef, type IdcConfig, type IdcCounts, type IdcLink, type IdcLog, type IdcStat, type IdcState } from '@shared/idcollector'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
import IdCollectorDriver from './idcollector.js'

const flog = moduleLog('idcollector')
const MAX_LOGS = 60
const MAX_RECENT = 25
const HOUR = 3600 * 1000
const NO_ACCOUNT = '_none'

interface StatusEvent {
  link: IdcLink
  tag: string | null
  error: string | null
}
interface Hit {
  id: string
  source: IdcStat['source']
  at: number
  guildId?: string | null
  channelId?: string
  messageId?: string
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: IdcConfig): void
  setEnabled(on: boolean): void
  seedIds(ids: string[]): void
  resetIds(): void
  disconnect(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: IdcLog) => void): void
  on(event: 'hit', cb: (h: Hit) => void): void
}

/** Collected ids + last export path, kept per account. */
interface Bucket {
  records: IdcStat[]
  lastExport: string | null
}

function sanitizeConfig(c: IdcConfig): IdcConfig {
  return { ...c, guildId: String(c.guildId ?? '').replace(/\D/g, '') }
}

function cleanRecords(arr: unknown): IdcStat[] {
  return Array.isArray(arr) ? arr.filter((r) => r && typeof r.id === 'string') : []
}

export function setupIdCollector(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'idcollector')
  const file = join(dir, 'config.json')
  const idsFile = join(dir, 'ids.json')
  const exportDir = join(app.getPath('downloads'), 'Darling Dumps', 'ids')

  // Read the legacy flat config BEFORE the store rewrites the file: it used to
  // carry `lastExport` next to the config, which the store does not keep.
  let legacyId: string | null = null
  let legacyExport: string | null = null
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (raw && typeof raw === 'object' && !raw.accounts) {
        if (typeof raw.accountId === 'string') legacyId = raw.accountId
        if (typeof raw.lastExport === 'string') legacyExport = raw.lastExport
      }
    }
  } catch {
    /* the store logs unreadable configs itself */
  }

  // Per-account config + enabled (hub rework, Option B).
  const store = createPerAccountStore<IdcConfig>({
    module: 'idcollector',
    defaults: { ...IDC_DEFAULT_CONFIG },
    sanitize: sanitizeConfig
  })

  // Collected ids, per account. ids.json = { accounts: { <id>: Bucket } }.
  // The legacy format was a flat array: it goes to the legacy account.
  const buckets = new Map<string, Bucket>()
  try {
    if (existsSync(idsFile)) {
      const raw = JSON.parse(readFileSync(idsFile, 'utf8'))
      if (Array.isArray(raw)) {
        buckets.set(legacyId || NO_ACCOUNT, { records: cleanRecords(raw), lastExport: legacyExport })
        flog.info('ids migrés vers le format par compte')
      } else if (raw && typeof raw === 'object' && raw.accounts && typeof raw.accounts === 'object') {
        for (const [id, b] of Object.entries(raw.accounts as Record<string, Partial<Bucket>>)) {
          buckets.set(id, {
            records: cleanRecords(b?.records),
            lastExport: typeof b?.lastExport === 'string' ? b.lastExport : null
          })
        }
      }
    } else if (legacyExport) {
      buckets.set(legacyId || NO_ACCOUNT, { records: [], lastExport: legacyExport })
    }
  } catch (err) {
    flog.warn(`ids illisibles : ${(err as Error).message}`)
  }

  const currentId = (): string | null => store.getCurrentAccountId()
  const bucketFor = (id: string | null): Bucket => {
    const k = id || NO_ACCOUNT
    let b = buckets.get(k)
    if (!b) {
      b = { records: [], lastExport: null }
      buckets.set(k, b)
    }
    return b
  }

  const writeIds = (): void => {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    writeFileSync(idsFile, JSON.stringify({ accounts: Object.fromEntries(buckets) }), 'utf8')
  }
  let saveTimer: ReturnType<typeof setTimeout> | null = null
  const saveIds = (): void => {
    if (saveTimer) return
    saveTimer = setTimeout(() => {
      saveTimer = null
      try {
        writeIds()
      } catch (err) {
        flog.error(`sauvegarde ids échouée : ${(err as Error).message}`)
      }
    }, 1500)
  }

  // Logs kept per account (hub rework, Phase 3): every enabled account collects
  // on its own login at once. Collecting is coupled to the connection.
  const logsByAcct = new Map<string, IdcLog[]>()
  const logsFor = (id: string | null): IdcLog[] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): IdcAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const counts = (records: IdcStat[]): IdcCounts => {
    let messages = 0
    let mentions = 0
    let joins = 0
    for (const r of records) {
      if (r.source === 'message') messages += 1
      else if (r.source === 'mention') mentions += 1
      else if (r.source === 'join') joins += 1
    }
    return { total: records.length, messages, mentions, joins }
  }

  const state = (): IdcState => {
    const id = currentId()
    const b = bucketFor(id)
    const st = multi.statusFor(id)
    const now = Date.now()
    const startOfDay = new Date().setHours(0, 0, 0, 0)
    let todayTotal = 0
    let lastHour = 0
    for (const r of b.records) {
      if (r.at >= startOfDay) todayTotal += 1
      if (r.at > now - HOUR) lastHour += 1
    }
    return {
      link: st.link as IdcLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      enabled: id ? multi.isActiveFor(id) : false,
      config: store.getConfig(id),
      counts: counts(b.records),
      todayTotal,
      lastHour,
      recent: b.records.slice(-MAX_RECENT).reverse(),
      lastExport: b.lastExport,
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(IDC.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (IdCollectorDriver as unknown as { new (): DriverLike })()
    driver.on('hit', (h) => {
      const rec: IdcStat = { id: h.id, at: h.at, source: h.source }
      if (h.messageId && h.channelId) {
        rec.guildId = h.guildId ?? null
        rec.channelId = h.channelId
        rec.messageId = h.messageId
      }
      bucketFor(id).records.push(rec)
      saveIds()
      sendIfSelected(id)
      multi.refresh()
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

  const multi = makeMultiConsumer<IdcConfig>({
    id: 'idcollector',
    nameKey: 'mod.idcollector.name',
    store,
    createDriver,
    // Connecting starts collecting: load config, arm it and seed known ids.
    onAttach: (id, driver) => {
      ;(driver as DriverLike).setConfig(store.getConfig(id))
      ;(driver as DriverLike).setEnabled(true)
      ;(driver as DriverLike).seedIds(bucketFor(id).records.map((r) => r.id))
    },
    getActivity: (id) => ({ count: bucketFor(id).records.length, labelKey: 'sbact.collected' }),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(IDC.getState, (): IdcState => state())
  ipcMain.handle(IDC.setAccount, (_e, id: string | null): IdcState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(IDC.connect, async (): Promise<IdcState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(IDC.disconnect, (): IdcState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(IDC.setEnabled, async (_e, on: boolean): Promise<IdcState> => {
    await multi.setEnabledFor(currentId(), !!on)
    return state()
  })
  ipcMain.handle(IDC.setConfig, (_e, patch: Partial<IdcConfig>): IdcState => {
    const id = currentId()
    store.patchConfig(id, patch || {})
    ;(multi.driverFor(id) as DriverLike | null)?.setConfig(store.getConfig(id))
    push()
    return state()
  })
  ipcMain.handle(IDC.export, (): IdcState => {
    const b = bucketFor(currentId())
    try {
      if (!existsSync(exportDir)) mkdirSync(exportDir, { recursive: true })
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const path = join(exportDir, `user_ids ${stamp}.txt`)
      writeFileSync(path, b.records.map((r) => r.id).join('\n') + (b.records.length ? '\n' : ''), 'utf8')
      b.lastExport = path
      saveIds()
      flog.info(`export : ${b.records.length} id(s) → ${path}`)
    } catch (err) {
      flog.error(`export échoué : ${(err as Error).message}`)
    }
    push()
    return state()
  })
  ipcMain.handle(IDC.openFolder, async (): Promise<IdcState> => {
    try {
      if (!existsSync(exportDir)) mkdirSync(exportDir, { recursive: true })
      await shell.openPath(exportDir)
    } catch (err) {
      flog.warn(`ouverture dossier : ${(err as Error).message}`)
    }
    return state()
  })
  ipcMain.handle(IDC.reset, (): IdcState => {
    const id = currentId()
    bucketFor(id).records = []
    ;(multi.driverFor(id) as DriverLike | null)?.resetIds()
    saveIds()
    push()
    return state()
  })
  ipcMain.handle(IDC.clearLog, (): IdcState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    push()
    return state()
  })

  flog.info('module ID Collector prêt (multi-comptes)')

  // Phone Link: the scalar settings the phone can edit for one account.
  // Lists stay on the PC page.
  const stopRemoteSettings = registerRemoteSettings('idcollector', {
    fields: [
      { kind: 'toggle', key: 'fromMessages', label: 'Noter les auteurs de messages', labelEn: 'Record message authors' },
      { kind: 'toggle', key: 'fromMentions', label: 'Noter les personnes mentionnées', labelEn: 'Record mentioned users' },
      { kind: 'toggle', key: 'fromJoins', label: 'Noter les arrivées sur un serveur', labelEn: 'Record server joins' },
      { kind: 'toggle', key: 'skipBots', label: 'Ignorer les bots', labelEn: 'Skip bots' },
      { kind: 'text', key: 'guildId', label: 'Seulement dans ce serveur (ID, vide = partout)', labelEn: 'Only in this server (ID, empty = everywhere)', max: 25, placeholder: '123456789012345678' }
    ],
    read: (accountId) => store.getConfig(accountId),
    apply: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: value } as Partial<IdcConfig>)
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
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
      try {
        writeIds()
        } catch (err) {
          flog.error(`sauvegarde ids échouée : ${(err as Error).message}`)
        }
    }
    ipcMain.removeHandler(IDC.getState)
    ipcMain.removeHandler(IDC.setAccount)
    ipcMain.removeHandler(IDC.connect)
    ipcMain.removeHandler(IDC.disconnect)
    ipcMain.removeHandler(IDC.setEnabled)
    ipcMain.removeHandler(IDC.setConfig)
    ipcMain.removeHandler(IDC.export)
    ipcMain.removeHandler(IDC.openFolder)
    ipcMain.removeHandler(IDC.reset)
    ipcMain.removeHandler(IDC.clearLog)
  }
}
