import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { CLIB, CLIB_DEFAULT_CONFIG, type ClibAccountRef, type ClibAddInput, type ClibCommand, type ClibConfig, type ClibLink, type ClibLog, type ClibState } from '@shared/cmdlib'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { sbSettings } from '../../selfbot/settings'
import CmdLibDriver from './cmdlib.js'

const flog = moduleLog('cmdlib')
const MAX_LOGS = 50
const MAX_COMMANDS = 1000
const NO_ACCOUNT = '_none'

interface StatusEvent {
  link: ClibLink
  tag: string | null
  error: string | null
}
interface Collect {
  command: string
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: ClibConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: ClibLog) => void): void
  on(event: 'collect', cb: (c: Collect) => void): void
}

/** One account's command library + last export path. */
interface Library {
  commands: ClibCommand[]
  lastExport: string | null
}

function makeId(): string {
  return `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

function sanitizeCommand(raw: unknown): ClibCommand | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const command = typeof r.command === 'string' ? r.command.trim().slice(0, 200) : ''
  if (!command) return null
  return {
    id: typeof r.id === 'string' && r.id ? r.id : makeId(),
    command,
    category: typeof r.category === 'string' ? r.category.slice(0, 40) : '',
    description: typeof r.description === 'string' ? r.description.slice(0, 300) : '',
    favorite: r.favorite === true,
    uses: Math.max(0, Number(r.uses) || 0),
    lastAt: typeof r.lastAt === 'number' ? r.lastAt : null,
    addedAt: typeof r.addedAt === 'number' ? r.addedAt : Date.now()
  }
}

function cleanCommands(arr: unknown): ClibCommand[] {
  return Array.isArray(arr) ? (arr.map(sanitizeCommand).filter(Boolean).slice(0, MAX_COMMANDS) as ClibCommand[]) : []
}

function sanitizeConfig(c: ClibConfig): ClibConfig {
  return {
    ...c,
    prefixes: String(c.prefixes ?? '').slice(0, 100),
    collectCategory: String(c.collectCategory ?? '').slice(0, 40)
  }
}

export function setupCmdLib(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'cmdlib')
  const file = join(dir, 'config.json')
  const libFile = join(dir, 'library.json')
  const exportDir = join(app.getPath('downloads'), 'Darling Dumps', 'commands')

  // Read the legacy flat config BEFORE the store rewrites the file: it used to
  // carry `collecting`, `commands` and `lastExport`, which the store does not keep.
  let legacy: { id: string | null; collecting: boolean; lib: Library } | null = null
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (raw && typeof raw === 'object' && !raw.accounts) {
        legacy = {
          id: typeof raw.accountId === 'string' ? raw.accountId : null,
          collecting: raw.collecting === true,
          lib: {
            commands: cleanCommands(raw.commands),
            lastExport: typeof raw.lastExport === 'string' ? raw.lastExport : null
          }
        }
      }
    }
  } catch {
    /* the store logs unreadable configs itself */
  }

  // Per-account config + collecting flag (hub rework, Option B).
  const store = createPerAccountStore<ClibConfig>({
    module: 'cmdlib',
    defaults: { ...CLIB_DEFAULT_CONFIG },
    sanitize: sanitizeConfig
  })
  if (legacy?.id && legacy.collecting) store.setEnabled(legacy.id, true)

  // Command library, per account. library.json = { accounts: { <id>: Library } }.
  const libs = new Map<string, Library>()
  try {
    if (existsSync(libFile)) {
      const raw = JSON.parse(readFileSync(libFile, 'utf8'))
      if (raw && typeof raw === 'object' && raw.accounts && typeof raw.accounts === 'object') {
        for (const [id, l] of Object.entries(raw.accounts as Record<string, Partial<Library>>)) {
          libs.set(id, { commands: cleanCommands(l?.commands), lastExport: typeof l?.lastExport === 'string' ? l.lastExport : null })
        }
      }
    }
  } catch (err) {
    flog.warn(`bibliothèque illisible : ${(err as Error).message}`)
  }
  const saveLibs = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(libFile, JSON.stringify({ accounts: Object.fromEntries(libs) }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }
  if (legacy && (legacy.lib.commands.length || legacy.lib.lastExport)) {
    const k = legacy.id || NO_ACCOUNT
    if (!libs.has(k)) libs.set(k, legacy.lib)
    saveLibs()
    flog.info('bibliothèque migrée vers le format par compte')
  }

  const currentId = (): string | null => store.getCurrentAccountId()
  const libFor = (id: string | null): Library => {
    const k = id || NO_ACCOUNT
    let l = libs.get(k)
    if (!l) {
      l = { commands: [], lastExport: null }
      libs.set(k, l)
    }
    return l
  }

  // Logs kept per account, so several accounts collect at once (hub rework,
  // Phase 3). Collecting is coupled to the connection.
  const logsByAcct = new Map<string, ClibLog[]>()
  const logsFor = (id: string | null): ClibLog[] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): ClibAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): ClibState => {
    const id = currentId()
    const l = libFor(id)
    const st = multi.statusFor(id)
    return {
      link: st.link as ClibLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      collecting: id ? multi.isActiveFor(id) : false,
      config: store.getConfig(id),
      commands: l.commands,
      lastExport: l.lastExport,
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(CLIB.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (CmdLibDriver as unknown as { new (): DriverLike })()
    driver.on('collect', (c) => {
      const cmd = c.command.trim()
      if (!cmd) return
      const l = libFor(id)
      const existing = l.commands.find((x) => x.command.toLowerCase() === cmd.toLowerCase())
      if (existing) {
        existing.uses += 1
        existing.lastAt = Date.now()
      } else {
        if (l.commands.length >= MAX_COMMANDS) return
        l.commands = [
          { id: makeId(), command: cmd, category: store.getConfig(id).collectCategory || '', description: '', favorite: false, uses: 1, lastAt: Date.now(), addedAt: Date.now() },
          ...l.commands
        ]
        flog.info(`commande collectée : ${cmd}`)
      }
      saveLibs()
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

  const multi = makeMultiConsumer<ClibConfig>({
    id: 'cmdlib',
    nameKey: 'mod.cmdlib.name',
    store,
    createDriver,
    // Connecting starts collecting: load config and arm it.
    onAttach: (id, driver) => {
      ;(driver as DriverLike).setConfig(store.getConfig(id))
      ;(driver as DriverLike).setEnabled(true)
    },
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(CLIB.getState, (): ClibState => state())
  ipcMain.handle(CLIB.setAccount, (_e, id: string | null): ClibState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(CLIB.connect, async (): Promise<ClibState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(CLIB.disconnect, (): ClibState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(CLIB.setCollecting, async (_e, on: boolean): Promise<ClibState> => {
    await multi.setEnabledFor(currentId(), !!on)
    return state()
  })
  ipcMain.handle(CLIB.setConfig, (_e, patch: Partial<ClibConfig>): ClibState => {
    const id = currentId()
    store.patchConfig(id, patch || {})
    ;(multi.driverFor(id) as DriverLike | null)?.setConfig(store.getConfig(id))
    push()
    return state()
  })
  ipcMain.handle(CLIB.add, (_e, input: ClibAddInput): ClibState => {
    const l = libFor(currentId())
    const command = String(input?.command || '').trim().slice(0, 200)
    if (command) {
      const existing = l.commands.find((x) => x.command.toLowerCase() === command.toLowerCase())
      if (!existing) {
        l.commands = [
          {
            id: makeId(),
            command,
            category: String(input.category || '').slice(0, 40),
            description: String(input.description || '').slice(0, 300),
            favorite: input.favorite === true,
            uses: 0,
            lastAt: null,
            addedAt: Date.now()
          },
          ...l.commands
        ].slice(0, MAX_COMMANDS)
        saveLibs()
      }
    }
    push()
    return state()
  })
  ipcMain.handle(CLIB.update, (_e, id: string, patch: Partial<ClibCommand>): ClibState => {
    const l = libFor(currentId())
    l.commands = l.commands.map((c) => {
      if (c.id !== id) return c
      return {
        ...c,
        command: typeof patch.command === 'string' ? patch.command.trim().slice(0, 200) || c.command : c.command,
        category: typeof patch.category === 'string' ? patch.category.slice(0, 40) : c.category,
        description: typeof patch.description === 'string' ? patch.description.slice(0, 300) : c.description,
        favorite: typeof patch.favorite === 'boolean' ? patch.favorite : c.favorite
      }
    })
    saveLibs()
    push()
    return state()
  })
  ipcMain.handle(CLIB.remove, (_e, id: string): ClibState => {
    const l = libFor(currentId())
    l.commands = l.commands.filter((c) => c.id !== id)
    saveLibs()
    push()
    return state()
  })
  ipcMain.handle(CLIB.clearAll, (): ClibState => {
    libFor(currentId()).commands = []
    saveLibs()
    push()
    return state()
  })
  ipcMain.handle(CLIB.export, (): ClibState => {
    const l = libFor(currentId())
    try {
      if (!existsSync(exportDir)) mkdirSync(exportDir, { recursive: true })
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const path = join(exportDir, `commands ${stamp}.txt`)
      const byCat = new Map<string, ClibCommand[]>()
      for (const c of l.commands) {
        const key = c.category || '(sans catégorie)'
        if (!byCat.has(key)) byCat.set(key, [])
        byCat.get(key)!.push(c)
      }
      const lines: string[] = [`Bibliothèque de commandes (${l.commands.length})`, '='.repeat(40), '']
      for (const [cat, list] of byCat) {
        lines.push(`## ${cat}`)
        for (const c of list) {
          lines.push(`${c.favorite ? '★ ' : ''}${c.command}${c.description ? ` : ${c.description}` : ''}${c.uses ? ` (x${c.uses})` : ''}`)
        }
        lines.push('')
      }
      writeFileSync(path, lines.join('\n'), 'utf8')
      l.lastExport = path
      saveLibs()
      flog.info(`export : ${l.commands.length} commande(s) → ${path}`)
    } catch (err) {
      flog.error(`export échoué : ${(err as Error).message}`)
    }
    push()
    return state()
  })
  ipcMain.handle(CLIB.openFolder, async (): Promise<ClibState> => {
    try {
      if (!existsSync(exportDir)) mkdirSync(exportDir, { recursive: true })
      await shell.openPath(exportDir)
    } catch (err) {
      flog.warn(`ouverture dossier : ${(err as Error).message}`)
    }
    return state()
  })
  ipcMain.handle(CLIB.clearLog, (): ClibState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    push()
    return state()
  })

  flog.info('module Command Library prêt (multi-comptes)')

  // ---- Remote settings (phone): the scalar options only; lists stay on the PC page.
  sbSettings.register('cmdlib', {
    fields: () => [
      { kind: 'text', key: 'prefixes', label: 'Préfixes à collecter (séparés par des virgules)', labelEn: 'Prefixes to collect (comma separated)', max: 100 },
      { kind: 'text', key: 'collectCategory', label: 'Catégorie des commandes collectées', labelEn: 'Category for collected commands', max: 60 }
    ],
    getValues: (accountId) => {
      const c = store.getConfig(accountId)
      return { prefixes: c.prefixes, collectCategory: c.collectCategory }
    },
    setValue: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: value } as Partial<ClibConfig>)
      ;(multi.driverFor(accountId) as DriverLike | null)?.setConfig(store.getConfig(accountId))
      sendIfSelected(accountId)
    }
  })

  return () => {
    sbSettings.unregister('cmdlib')
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    for (const ch of Object.values(CLIB)) {
      if (ch !== CLIB.event) ipcMain.removeHandler(ch)
    }
  }
}
