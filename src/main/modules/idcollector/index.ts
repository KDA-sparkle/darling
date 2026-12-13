import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { IDC, IDC_DEFAULT_CONFIG, type IdcAccountRef, type IdcConfig, type IdcCounts, type IdcLink, type IdcLog, type IdcStat, type IdcState } from '@shared/idcollector'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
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

  const driver = new (IdCollectorDriver as unknown as { new (): DriverLike })()

  let link: IdcLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: IdcLog[] = []

  // Push the current account's config + enabled + known ids into the driver.
  const applyToDriver = (): void => {
    const id = currentId()
    driver.setConfig(store.getConfig(id))
    driver.setEnabled(store.getEnabled(id))
    driver.seedIds(bucketFor(id).records.map((r) => r.id))
  }
  applyToDriver()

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
    const now = Date.now()
    const startOfDay = new Date().setHours(0, 0, 0, 0)
    let todayTotal = 0
    let lastHour = 0
    for (const r of b.records) {
      if (r.at >= startOfDay) todayTotal += 1
      if (r.at > now - HOUR) lastHour += 1
    }
    return {
      link,
      tag,
      error,
      accountId: id,
      accounts: accounts(),
      enabled: store.getEnabled(id),
      config: store.getConfig(id),
      counts: counts(b.records),
      todayTotal,
      lastHour,
      recent: b.records.slice(-MAX_RECENT).reverse(),
      lastExport: b.lastExport,
      logs
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(IDC.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('hit', (h) => {
    const rec: IdcStat = { id: h.id, at: h.at, source: h.source }
    if (h.messageId && h.channelId) {
      rec.guildId = h.guildId ?? null
      rec.channelId = h.channelId
      rec.messageId = h.messageId
    }
    bucketFor(currentId()).records.push(rec)
    saveIds()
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
    id: 'idcollector',
    nameKey: 'mod.idcollector.name',
    getActivity: () => ({ count: bucketFor(currentId()).records.length, labelKey: 'sbact.collected' }),
    driver,
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
      // Load the newly selected account's own settings and ids into the driver.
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
  ipcMain.handle(IDC.getState, (): IdcState => state())
  ipcMain.handle(IDC.setAccount, (_e, id: string | null): IdcState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(IDC.connect, async (): Promise<IdcState> => {
    await consumer.connect()
    driver.setEnabled(store.getEnabled(currentId()))
    return state()
  })
  ipcMain.handle(IDC.disconnect, (): IdcState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(IDC.setEnabled, (_e, on: boolean): IdcState => {
    store.setEnabled(currentId(), !!on)
    driver.setEnabled(!!on)
    push()
    return state()
  })
  ipcMain.handle(IDC.setConfig, (_e, patch: Partial<IdcConfig>): IdcState => {
    store.patchConfig(currentId(), patch || {})
    applyToDriver()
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
    bucketFor(currentId()).records = []
    driver.resetIds()
    saveIds()
    push()
    return state()
  })
  ipcMain.handle(IDC.clearLog, (): IdcState => {
    logs = []
    push()
    return state()
  })

  flog.info('module ID Collector prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
      try {
        writeIds()
      } catch {
        /* noop */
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
