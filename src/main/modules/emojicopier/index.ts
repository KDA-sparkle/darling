import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import {
  EC,
  type EcAccountRef,
  type EcGuildRef,
  type EcLink,
  type EcMode,
  type EcProgress,
  type EcState
} from '@shared/emojicopier'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import EmojiCopierDriver from './emoji.js'

const flog = moduleLog('emojicopier')
const MAX_LOGS = 60

interface StatusEvent {
  link: EcLink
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
  copy(sourceId: string, targetId: string, mode: EcMode): Promise<{ ok: boolean; error?: string }>
  cancel(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'guilds', cb: (g: EcGuildRef[]) => void): void
  on(event: 'progress', cb: (p: EcProgress) => void): void
}

export function setupEmojiCopier(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'emojicopier')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (EmojiCopierDriver as unknown as { new (): DriverLike })()

  let link: EcLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let guilds: EcGuildRef[] = []
  let copying = false
  let progress: EcProgress | null = null
  let logs: EcState['logs'] = []

  const accounts = (): EcAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): EcState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    guilds,
    copying,
    progress,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(EC.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    push()
  })
  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('guilds', (g) => {
    guilds = g
    push()
  })
  driver.on('progress', (p) => {
    progress = p
    push()
  })

  const consumer = makeConsumer({
    id: 'emojicopier',
    nameKey: 'mod.emojicopier.name',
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
    }
  })

  ipcMain.handle(EC.getState, (): EcState => state())
  ipcMain.handle(EC.setAccount, (_e, id: string | null): EcState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(EC.connect, async (): Promise<EcState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(EC.disconnect, (): EcState => {
    consumer.disconnect()
    guilds = []
    progress = null
    return state()
  })
  ipcMain.handle(
    EC.copy,
    async (_e, opts: { sourceId: string; targetId: string; mode: EcMode }) => {
      if (copying) return { ok: false, error: 'Copie déjà en cours' }
      copying = true
      progress = null
      push()
      const r = await driver.copy(String(opts.sourceId), String(opts.targetId), opts.mode)
      copying = false
      push()
      return r
    }
  )
  ipcMain.handle(EC.cancel, (): EcState => {
    driver.cancel()
    return state()
  })
  ipcMain.handle(EC.clearLog, (): EcState => {
    logs = []
    return state()
  })

  flog.info('module Emoji Copier prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(EC.getState)
    ipcMain.removeHandler(EC.setAccount)
    ipcMain.removeHandler(EC.connect)
    ipcMain.removeHandler(EC.disconnect)
    ipcMain.removeHandler(EC.copy)
    ipcMain.removeHandler(EC.cancel)
    ipcMain.removeHandler(EC.clearLog)
  }
}
