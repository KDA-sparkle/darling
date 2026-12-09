import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { MODULE_BY_ID } from '@shared/modules'
import { useApp } from './store'

// ---------------------------------------------------------------------------
// Darling's "theme-life" core — the state that makes the yandere skin feel
// alive instead of merely decorative. Everything here lives in the renderer and
// is persisted to localStorage (not sensitive). Five systems read from it:
//   • Affection  — a relationship gauge that grows with use and decays when you
//                  stay away; it is the backbone every other system reads.
//   • Mood       — a time-of-day + affection derived state.
//   • Corruption — a 0..100 meter that creeps up with certain interactions and
//                  slowly drives the FX darker.
//   • Secret events — rare hidden moments, random or trigger-based.
//   • Living wallpaper — the dashboard character reacts to all of the above.
// ---------------------------------------------------------------------------

export interface YanLifeState {
  affection: number // 0..100
  corruption: number // 0..100
  opens: number
  lastSeen: number // epoch ms
  bondSince: number // first-ever open
  secrets: string[] // unlocked secret ids
}

const KEY = 'darling.yanlife.v1'

function defaults(): YanLifeState {
  const now = Date.now()
  return { affection: 8, corruption: 0, opens: 0, lastSeen: now, bondSince: now, secrets: [] }
}

const clamp = (n: number, lo = 0, hi = 100): number => Math.max(lo, Math.min(hi, n))

function load(): YanLifeState {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null') as Partial<YanLifeState> | null
    if (!raw) return defaults()
    const d = defaults()
    return {
      affection: clamp(Number(raw.affection ?? d.affection)),
      corruption: clamp(Number(raw.corruption ?? d.corruption)),
      opens: Math.max(0, Number(raw.opens ?? d.opens)),
      lastSeen: Number(raw.lastSeen ?? d.lastSeen),
      bondSince: Number(raw.bondSince ?? d.bondSince),
      secrets: Array.isArray(raw.secrets) ? raw.secrets.filter((s) => typeof s === 'string') : []
    }
  } catch {
    return defaults()
  }
}

function save(s: YanLifeState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* ignore quota / privacy mode */
  }
}

// --------------------------------------------------------------- derived tiers
export type AffectionTier = 'wary' | 'attached' | 'smitten' | 'obsessed' | 'yours'

export function affectionTier(a: number): AffectionTier {
  if (a < 20) return 'wary'
  if (a < 40) return 'attached'
  if (a < 65) return 'smitten'
  if (a < 88) return 'obsessed'
  return 'yours'
}

export type MoodId = 'tender' | 'calm' | 'possessive' | 'nocturnal'

/** Time-of-day base mood, nudged toward "possessive" by high affection. */
export function deriveMood(date: Date, affection: number): MoodId {
  const h = date.getHours()
  let base: MoodId
  if (h >= 0 && h < 5) base = 'nocturnal'
  else if (h < 12) base = 'tender'
  else if (h < 18) base = 'calm'
  else base = 'possessive'
  // the more she loves you, the more a calm afternoon still simmers
  if (affection >= 88 && base === 'calm') base = 'possessive'
  return base
}

// How strongly the whole yandere FX layer should read, 0.35..1.3, from the
// relationship. Higher affection + corruption = more intense haunting.
export function fxIntensity(s: YanLifeState): number {
  return clamp(0.4 + s.affection / 140 + s.corruption / 220, 0, 1.4) as number
}

// --------------------------------------------------------- growth / decay math
/** Apply time-away decay, an open bonus, and record the visit. Pure. */
function applyVisit(prev: YanLifeState, now: number): YanLifeState {
  const hoursAway = Math.max(0, (now - prev.lastSeen) / 3_600_000)
  // she misses you: ~0.6 affection lost per hour away, gentle, capped.
  const decay = Math.min(prev.affection, hoursAway * 0.6)
  // corruption cools very slowly while you're gone.
  const cooled = Math.max(0, prev.corruption - hoursAway * 0.4)
  const openBonus = prev.opens === 0 ? 4 : 2.5
  return {
    ...prev,
    affection: clamp(prev.affection - decay + openBonus),
    corruption: clamp(cooled),
    opens: prev.opens + 1,
    lastSeen: now
  }
}

export type BumpKind = 'navigate' | 'linger' | 'token' | 'rage' | 'gift'

function applyBump(prev: YanLifeState, kind: BumpKind, now: number): YanLifeState {
  let { affection, corruption } = prev
  switch (kind) {
    case 'navigate':
      affection += 0.35
      break
    case 'linger': // periodic tick while the app stays open & focused
      affection += 0.15
      break
    case 'token': // using a selfbot module excites the darker side
      affection += 0.5
      corruption += 1.6
      break
    case 'rage': // rapid frantic clicking
      corruption += 2.2
      break
    case 'gift': // secret-event reward
      affection += 3
      break
  }
  return { ...prev, affection: clamp(affection), corruption: clamp(corruption), lastSeen: now }
}

// ------------------------------------------------------------------- context
interface YanLifeValue {
  life: YanLifeState
  tier: AffectionTier
  mood: MoodId
  intensity: number
  bump: (kind: BumpKind) => void
  unlockSecret: (id: string) => boolean // returns true if newly unlocked
  reset: () => void
}

const Ctx = createContext<YanLifeValue | null>(null)

export function YanLifeProvider({ children }: { children: ReactNode }): ReactNode {
  const { route, settings } = useApp()
  const [life, setLife] = useState<YanLifeState>(() => applyVisit(load(), Date.now()))
  const [now, setNow] = useState(() => Date.now())

  // persist on every change
  useEffect(() => save(life), [life])

  // affection on navigation (one bump per route change, not the first paint)
  const firstRoute = useRef(true)
  useEffect(() => {
    if (firstRoute.current) {
      firstRoute.current = false
      return
    }
    // opening a selfbot (token) module feeds the darker side → corruption.
    const needsToken = (MODULE_BY_ID as Record<string, { needsToken?: boolean }>)[route]?.needsToken
    setLife((p) => applyBump(p, needsToken ? 'token' : 'navigate', Date.now()))
  }, [route])

  // frantic clicking (6+ clicks within 1.5s) spikes corruption.
  useEffect(() => {
    const times: number[] = []
    const onClick = (): void => {
      const now = Date.now()
      times.push(now)
      while (times.length && now - times[0] > 1500) times.shift()
      if (times.length >= 6) {
        times.length = 0
        setLife((p) => applyBump(p, 'rage', Date.now()))
      }
    }
    window.addEventListener('click', onClick)
    return () => window.removeEventListener('click', onClick)
  }, [])

  // slow passive growth while the window is focused + a clock for mood
  useEffect(() => {
    const tick = (): void => {
      setNow(Date.now())
      if (document.hasFocus()) setLife((p) => applyBump(p, 'linger', Date.now()))
    }
    const iv = window.setInterval(tick, 60_000)
    return () => window.clearInterval(iv)
  }, [])

  const bump = useCallback((kind: BumpKind) => setLife((p) => applyBump(p, kind, Date.now())), [])

  const unlockSecret = useCallback((id: string): boolean => {
    let created = false
    setLife((p) => {
      if (p.secrets.includes(id)) return p
      created = true
      return applyBump({ ...p, secrets: [...p.secrets, id] }, 'gift', Date.now())
    })
    return created
  }, [])

  const reset = useCallback(() => {
    const d = defaults()
    setLife(d)
    save(d)
  }, [])

  const tier = useMemo(() => affectionTier(life.affection), [life.affection])
  const mood = useMemo(() => deriveMood(new Date(now), life.affection), [now, life.affection])
  const intensity = useMemo(() => fxIntensity(life), [life])

  // Publish the live numbers as CSS variables so the FX layer and any themed
  // surface can react without prop-drilling. Only meaningful in yandere.
  useEffect(() => {
    const el = document.documentElement
    el.style.setProperty('--yan-intensity', String(intensity.toFixed(3)))
    el.style.setProperty('--yan-affection', String(Math.round(life.affection)))
    el.style.setProperty('--yan-corruption', String(Math.round(life.corruption)))
    el.dataset.yanMood = settings.theme === 'yandere' ? mood : ''
    el.dataset.yanTier = settings.theme === 'yandere' ? tier : ''
  }, [intensity, life.affection, life.corruption, mood, tier, settings.theme])

  const value = useMemo<YanLifeValue>(
    () => ({ life, tier, mood, intensity, bump, unlockSecret, reset }),
    [life, tier, mood, intensity, bump, unlockSecret, reset]
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useYanLife(): YanLifeValue {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useYanLife must be used within YanLifeProvider')
  return ctx
}
