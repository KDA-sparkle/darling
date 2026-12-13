import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { CLIB, CLIB_DEFAULT_CONFIG, type ClibAccountRef, type ClibAddInput, type ClibCommand, type ClibConfig, type ClibLink, type ClibLog, type ClibState } from '@shared/cmdlib'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import CmdLibDriver from './cmdlib.js'

const flog = moduleLog('cmdlib')
const MAX_LOGS = 50
const MAX_COMMANDS = 1000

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

export function setupCmdLib(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'cmdlib')
  const file = join(dir, 'config.json')
  const exportDir = join(app.getPath('downloads'), 'Darling Dumps', 'commands')

  let accountId: string | null = null
  let collecting = false
  let config: ClibConfig = { ...CLIB_DEFAULT_CONFIG }
  let commands: ClibCommand[] = []
  let lastExport: string | null = null

  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (typeof raw.collecting === 'boolean') collecting = raw.collecting
      if (raw.config && typeof raw.config === 'object') config = { ...CLIB_DEFAULT_CONFIG, ...raw.config }
      if (Array.isArray(raw.commands)) commands = raw.commands.map(sanitizeCommand).filter(Boolean).slice(0, MAX_COMMANDS) as ClibCommand[]
      if (typeof raw.lastExport === 'string') lastExport = raw.lastExport
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId, collecting, config, commands, lastExport }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (CmdLibDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)
  driver.setEnabled(collecting)

  let link: ClibLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: ClibLog[] = []

  const accounts = (): ClibAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): ClibState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    collecting,
    config,
    commands,
    lastExport,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(CLIB.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('collect', (c) => {
    const cmd = c.command.trim()
    if (!cmd) return
    const existing = commands.find((x) => x.command.toLowerCase() === cmd.toLowerCase())
    if (existing) {
      existing.uses += 1
      existing.lastAt = Date.now()
    } else {
      if (commands.length >= MAX_COMMANDS) return
      commands = [
        { id: makeId(), command: cmd, category: config.collectCategory || '', description: '', favorite: false, uses: 1, lastAt: Date.now(), addedAt: Date.now() },
        ...commands
      ]
      flog.info(`commande collectée : ${cmd}`)
    }
    save()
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
    id: 'cmdlib',
    nameKey: 'mod.cmdlib.name',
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
    onActiveChange: (on) => {
      collecting = on
      save()
      driver.setEnabled(on)
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(CLIB.getState, (): ClibState => state())
  ipcMain.handle(CLIB.setAccount, (_e, id: string | null): ClibState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(CLIB.connect, async (): Promise<ClibState> => {
    await consumer.connect()
    driver.setEnabled(collecting)
    return state()
  })
  ipcMain.handle(CLIB.disconnect, (): ClibState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(CLIB.setCollecting, (_e, on: boolean): ClibState => {
    collecting = !!on
    save()
    driver.setEnabled(collecting)
    push()
    return state()
  })
  ipcMain.handle(CLIB.setConfig, (_e, patch: Partial<ClibConfig>): ClibState => {
    config = { ...config, ...(patch || {}) }
    save()
    driver.setConfig(config)
    push()
    return state()
  })
  ipcMain.handle(CLIB.add, (_e, input: ClibAddInput): ClibState => {
    const command = String(input?.command || '').trim().slice(0, 200)
    if (command) {
      const existing = commands.find((x) => x.command.toLowerCase() === command.toLowerCase())
      if (!existing) {
        commands = [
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
          ...commands
        ].slice(0, MAX_COMMANDS)
        save()
      }
    }
    push()
    return state()
  })
  ipcMain.handle(CLIB.update, (_e, id: string, patch: Partial<ClibCommand>): ClibState => {
    commands = commands.map((c) => {
      if (c.id !== id) return c
      return {
        ...c,
        command: typeof patch.command === 'string' ? patch.command.trim().slice(0, 200) || c.command : c.command,
        category: typeof patch.category === 'string' ? patch.category.slice(0, 40) : c.category,
        description: typeof patch.description === 'string' ? patch.description.slice(0, 300) : c.description,
        favorite: typeof patch.favorite === 'boolean' ? patch.favorite : c.favorite
      }
    })
    save()
    push()
    return state()
  })
  ipcMain.handle(CLIB.remove, (_e, id: string): ClibState => {
    commands = commands.filter((c) => c.id !== id)
    save()
    push()
    return state()
  })
  ipcMain.handle(CLIB.clearAll, (): ClibState => {
    commands = []
    save()
    push()
    return state()
  })
  ipcMain.handle(CLIB.export, (): ClibState => {
    try {
      if (!existsSync(exportDir)) mkdirSync(exportDir, { recursive: true })
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const path = join(exportDir, `commands ${stamp}.txt`)
      const byCat = new Map<string, ClibCommand[]>()
      for (const c of commands) {
        const key = c.category || '—'
        if (!byCat.has(key)) byCat.set(key, [])
        byCat.get(key)!.push(c)
      }
      const lines: string[] = [`Bibliothèque de commandes (${commands.length})`, '='.repeat(40), '']
      for (const [cat, list] of byCat) {
        lines.push(`## ${cat}`)
        for (const c of list) {
          lines.push(`${c.favorite ? '★ ' : ''}${c.command}${c.description ? ` — ${c.description}` : ''}${c.uses ? ` (x${c.uses})` : ''}`)
        }
        lines.push('')
      }
      writeFileSync(path, lines.join('\n'), 'utf8')
      lastExport = path
      save()
      flog.info(`export : ${commands.length} commande(s) → ${path}`)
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
    logs = []
    push()
    return state()
  })

  flog.info('module Command Library prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    for (const ch of Object.values(CLIB)) {
      if (ch !== CLIB.event) ipcMain.removeHandler(ch)
    }
  }
}
