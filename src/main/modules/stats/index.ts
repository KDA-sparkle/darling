import { BrowserWindow, ipcMain } from 'electron'
import {
  STATS,
  VOICE_KIND,
  emptyTotals,
  formatVoiceMs,
  type StatAccount,
  type StatKind,
  type StatPeriod,
  type StatsSummary
} from '@shared/stats'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'
import { StatsStore } from './store'
import StatsTracker from './tracker.js'

const flog = moduleLog('stats')

interface TrackerEvent {
  id: string
  kind: StatKind
  at: number
  guildId: string
  guildName: string
  /** 1 for a counted action; elapsed ms for the 'voice' duration kind. */
  amount?: number
}
interface TrackerStatus {
  id: string
  link: StatAccount['link']
  error: string | null
  at: number
}
interface TrackerLike {
  connect(id: string, token: string): Promise<{ ok: boolean; tag?: string | null; error?: string }>
  disconnect(id: string): void
  stopAll(): void
  isTracking(id: string): boolean
  list(): string[]
  on(event: 'event', cb: (e: TrackerEvent) => void): void
  on(event: 'status', cb: (s: TrackerStatus) => void): void
}

export function setupStats(getWindow: () => BrowserWindow | null): () => void {
  const store = new StatsStore()
  store.load()

  const tracker = new (StatsTracker as unknown as { new (): TrackerLike })()

  // per-account link/error, kept in sync from tracker status events
  const link = new Map<string, { link: StatAccount['link']; error: string | null }>()
  // per-account, per-minute deltas for the "constant log" heartbeat
  const minute = new Map<string, Record<StatKind, number>>()

  const push = (): void => {
    getWindow()?.webContents.send(STATS.accounts, buildAccounts())
  }
  const tick = (id: string): void => {
    getWindow()?.webContents.send(STATS.tick, id)
  }

  const buildAccounts = (): StatAccount[] =>
    listEntries().map((e) => {
      const l = link.get(e.id)
      return {
        id: e.id,
        label: e.label,
        username: e.username,
        link: l?.link ?? 'offline',
        error: l?.error ?? null,
        tracking: tracker.isTracking(e.id)
      }
    })

  // ---- tracker wiring -------------------------------------------------------
  tracker.on('status', (s) => {
    link.set(s.id, { link: s.link, error: s.error })
    if (s.link === 'online') flog.info(`tracking en ligne : ${label(s.id)}`)
    else if (s.link === 'error') flog.error(`tracking erreur (${label(s.id)}) : ${s.error ?? '?'}`)
    else if (s.link === 'offline') flog.info(`tracking arrêté : ${label(s.id)}`)
    push()
  })

  tracker.on('event', (e) => {
    const amount = e.amount ?? 1
    store.add(e.id, e.kind, e.at, e.guildId, e.guildName, amount)
    const m = minute.get(e.id) ?? emptyTotals()
    m[e.kind] += amount
    minute.set(e.id, m)
    tick(e.id)
  })

  const label = (id: string): string => listEntries().find((e) => e.id === id)?.label ?? id

  // ---- constant logging heartbeat (one summary line/min per active account) -
  const heartbeat = setInterval(() => {
    for (const [id, m] of minute) {
      const parts = (Object.keys(m) as StatKind[])
        .filter((k) => m[k] > 0)
        .map((k) => (k === VOICE_KIND ? `+${formatVoiceMs(m[k])} ${k}` : `+${m[k]} ${k}`))
      if (parts.length) flog.info(`[${label(id)}] ${parts.join(', ')} (dernière minute)`)
    }
    minute.clear()
  }, 60_000)

  // ---- auto-start the accounts the user left tracking -----------------------
  const startTracking = async (id: string): Promise<void> => {
    if (tracker.isTracking(id)) return
    const token = revealEntry(id)
    if (!token) {
      flog.warn(`démarrage impossible (${label(id)}) : token introuvable dans le coffre`)
      link.set(id, { link: 'error', error: 'token-introuvable' })
      push()
      return
    }
    link.set(id, { link: 'connecting', error: null })
    push()
    await tracker.connect(id, token)
  }

  for (const id of store.tracking()) {
    if (listEntries().some((e) => e.id === id)) void startTracking(id)
  }

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(STATS.list, (): StatAccount[] => buildAccounts())

  ipcMain.handle(STATS.start, async (_e, id: string): Promise<StatAccount[]> => {
    await startTracking(id)
    store.setTracking([...new Set([...store.tracking(), id])])
    return buildAccounts()
  })

  ipcMain.handle(STATS.stop, (_e, id: string): StatAccount[] => {
    tracker.disconnect(id)
    store.setTracking(store.tracking().filter((x) => x !== id))
    return buildAccounts()
  })

  ipcMain.handle(STATS.summary, (_e, id: string, period: StatPeriod): StatsSummary =>
    store.summary(id, period)
  )

  ipcMain.handle(STATS.reset, (_e, id: string): void => {
    store.reset(id)
    flog.info(`compteurs remis à zéro : ${label(id)}`)
    tick(id)
  })

  flog.info(`module Stats prêt, ${store.tracking().length} compte(s) suivi(s) au démarrage`)

  return () => {
    clearInterval(heartbeat)
    try {
      tracker.stopAll()
    } catch {
      /* noop */
    }
    store.saveNow()
    ipcMain.removeHandler(STATS.list)
    ipcMain.removeHandler(STATS.start)
    ipcMain.removeHandler(STATS.stop)
    ipcMain.removeHandler(STATS.summary)
    ipcMain.removeHandler(STATS.reset)
  }
}
