import { BrowserWindow, ipcMain } from 'electron'
import { QF2, type QfLog, type QfQuest, type QfState, type QfStats } from '@shared/questfarm'
import { revealEntry } from '../../vault'
// Vendored, pure-fetch logic from the original "discordquest farm token" project.
// The module exposes { QuestManager, DiscordAPI, USER_AGENT } as ESM named exports.
import { QuestManager as QuestManagerRaw, DiscordAPI as DiscordAPIRaw } from './questManager.js'

const QuestManager = QuestManagerRaw as unknown as new (
  token: string,
  opts: { dryRun?: boolean; lang?: string }
) => QuestManagerInstance
const DiscordAPI = DiscordAPIRaw as unknown as new (token: string) => { get(path: string): Promise<unknown> }

interface QuestManagerInstance {
  stats: QfStats
  dryRun: boolean
  on(ev: string, cb: (payload: unknown) => void): void
  stop(): void
  loop(intervalMs: number): Promise<void>
  fetchQuests(): Promise<QfQuest[]>
}

export function setupQuestFarm(getWindow: () => BrowserWindow | null): () => void {
  let token: string | null = null
  let user: string | null = null
  let active: QuestManagerInstance | null = null
  let dryRun = false
  let lastQuests: QfQuest[] = []
  let logs: QfLog[] = []
  const stats = (): QfStats => active?.stats ?? { found: 0, completed: 0, claimed: 0, credits: 0 }

  const emit = (payload: unknown): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(QF2.event, payload)
  }

  const state = (): QfState => ({
    hasToken: !!token,
    user,
    running: !!active,
    dryRun,
    stats: stats(),
    quests: lastQuests,
    logs: logs.slice(-300)
  })

  const resolveToken = (opts: { vaultId?: string; token?: string }): string | null => {
    if (opts.vaultId) return revealEntry(opts.vaultId)
    const t = (opts.token ?? '').trim()
    return t || null
  }

  const attach = (m: QuestManagerInstance): void => {
    m.on('log', (l) => {
      logs.push(l as QfLog)
      if (logs.length > 400) logs = logs.slice(-300)
      emit({ kind: 'log', log: l })
    })
    m.on('quests', (q) => {
      lastQuests = q as QfQuest[]
      emit({ kind: 'quests', quests: q })
    })
    m.on('stats', (s) => emit({ kind: 'stats', stats: s }))
    m.on('progress', () => {
      /* progress is reflected on the next quests emit */
    })
    m.on('stopped', () => {
      active = null
      emit({ kind: 'state', running: false })
    })
  }

  ipcMain.handle(QF2.getState, () => state())

  ipcMain.handle(QF2.useToken, async (_e, opts: { vaultId?: string; token?: string }) => {
    const t = resolveToken(opts)
    if (!t) return { ok: false, error: 'No token provided' }
    try {
      const api = new DiscordAPI(t)
      const me = (await api.get('/users/@me')) as { username?: string; __status__?: number } | null
      if (!me || me.__status__) return { ok: false, error: 'Invalid token' }
      token = t
      user = me.username ?? null
      return { ok: true, user: user ?? undefined }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })

  ipcMain.handle(QF2.forget, () => {
    active?.stop()
    active = null
    token = null
    user = null
    lastQuests = []
    return state()
  })

  ipcMain.handle(QF2.scan, async () => {
    if (!token) return []
    const tmp = new QuestManager(token, { lang: 'fr' })
    lastQuests = await tmp.fetchQuests()
    return lastQuests
  })

  ipcMain.handle(QF2.start, (_e, opts: { dryRun?: boolean; intervalMs?: number }) => {
    if (!token) return { ok: false, error: 'No token' }
    if (active) return { ok: true }
    dryRun = !!opts?.dryRun
    const m = new QuestManager(token, { dryRun, lang: 'fr' })
    attach(m)
    active = m
    emit({ kind: 'state', running: true })
    m.loop(opts?.intervalMs || 900_000).catch(() => {
      active = null
      emit({ kind: 'state', running: false })
    })
    return { ok: true }
  })

  ipcMain.handle(QF2.stop, () => {
    active?.stop()
  })

  return () => active?.stop()
}
