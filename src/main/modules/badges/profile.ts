// Read-only account mirror: assembles the profile + the three activity "orbs"
// the UI shows on the right. Ported from spoof-discord-badges' profile code.
import type { BgFlag, BgOrb, BgOrbKey, BgProfile } from '@shared/badges'
import { ACTIVITY, BADGES_URL, FLAGS, ME_PLAIN, NITRO, STATS_URL, USER_AGENT, snowflakeDate } from './science'

const CDN = 'https://cdn.discordapp.com'

async function getJson(url: string, token: string, superProps = ''): Promise<unknown> {
  if (!token) return null
  const headers: Record<string, string> = {
    authorization: token, 'user-agent': USER_AGENT, accept: '*/*', 'x-discord-locale': 'en-GB'
  }
  if (superProps) headers['x-super-properties'] = superProps
  try {
    const r = await fetch(url, { headers })
    if (!r.ok) return null
    return await r.json()
  } catch {
    return null
  }
}

function pickList(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) return data as Record<string, unknown>[]
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>
    for (const key of ['badges', 'items', 'data', 'stats', 'applications']) {
      if (Array.isArray(obj[key])) return obj[key] as Record<string, unknown>[]
    }
    const vals = Object.values(obj)
    if (vals.length && vals.every((v) => v && typeof v === 'object')) return vals as Record<string, unknown>[]
  }
  return []
}

const BY_ID: Record<string, BgOrbKey> = {
  'orb-time': 'game_time',
  'orb-variety': 'variety',
  'orb-streaming': 'streaming'
}

function badgeId(entry: Record<string, unknown>): string {
  for (const key of ['id', 'badge_id', 'slug', 'key']) {
    const v = entry[key]
    if (typeof v === 'string' && v) return v
  }
  return ''
}

function badgeValue(entry: Record<string, unknown>): number | null {
  for (const key of ['progress', 'current', 'value', 'count', 'hours', 'total']) {
    const v = entry[key]
    if (typeof v === 'number') return v
    if (v && typeof v === 'object') {
      const inner = v as Record<string, unknown>
      for (const ik of ['current', 'value', 'progress', 'total']) {
        if (typeof inner[ik] === 'number') return inner[ik] as number
      }
    }
  }
  return null
}

async function badgeProgress(token: string): Promise<Record<string, { tier: number | null; value: number | null }>> {
  const out: Record<string, { tier: number | null; value: number | null }> = {}
  for (const entry of pickList(await getJson(BADGES_URL, token))) {
    const key = BY_ID[badgeId(entry).toLowerCase()]
    if (!key) continue
    const tier = typeof entry['tier'] === 'number' ? (entry['tier'] as number) : typeof entry['level'] === 'number' ? (entry['level'] as number) : null
    out[key] = { tier, value: badgeValue(entry) }
  }
  return out
}

const STAT_UNITS: Record<string, number> = {
  total_duration: 1, duration: 1, total_ms: 1, total_seconds: 1000,
  seconds: 1000, minutes: 60_000, hours: 3_600_000
}

async function statsFallback(token: string): Promise<{ game_time: number | null; variety: number | null }> {
  const apps = pickList(await getJson(STATS_URL, token))
  let totalMs = 0
  let counted = 0
  for (const app of apps) {
    for (const [key, factor] of Object.entries(STAT_UNITS)) {
      const v = app[key]
      if (typeof v === 'number') {
        totalMs += v * factor
        counted++
        break
      }
    }
  }
  return { game_time: counted ? totalMs / 3_600_000 : null, variety: counted ? counted : null }
}

function buildOrb(key: BgOrbKey, value: number | null, tier: number | null): BgOrb {
  const [label, unit, tiers] = ACTIVITY[key]
  const thresholds = tiers.map(([t]) => t)
  const tierNames = new Map(tiers)
  let tierName: string | null = null
  if (tier != null && tier > 0 && tier <= tiers.length) tierName = tiers[tier - 1][1]
  else if (value != null) {
    const reached = thresholds.filter((t) => value >= t)
    if (reached.length) tierName = tierNames.get(reached[reached.length - 1]) ?? null
  }
  let nextThreshold: number | null = null
  let nextName: string | null = null
  if (value != null) {
    const next = thresholds.find((t) => value < t)
    if (next != null) {
      nextThreshold = next
      nextName = tierNames.get(next) ?? null
    }
  }
  return { key, label, unit, value, tier, tierName, nextThreshold, nextName, thresholds }
}

function decodeFlags(publicFlags: number): BgFlag[] {
  const out: BgFlag[] = []
  for (const [bitStr, [label, glyph]] of Object.entries(FLAGS)) {
    const bit = Number(bitStr)
    if ((publicFlags & bit) === bit) out.push({ label, glyph })
  }
  return out
}

export async function fetchProfile(token: string, superProps: string): Promise<BgProfile | null> {
  const me = (await getJson(ME_PLAIN, token)) as Record<string, unknown> | null
  if (!me) return null
  const id = typeof me['id'] === 'string' ? (me['id'] as string) : null

  let bio: string | null = typeof me['bio'] === 'string' ? (me['bio'] as string) : null
  let pronouns: string | null = null
  let banner: string | null = typeof me['banner'] === 'string' ? (me['banner'] as string) : null
  if (id) {
    const prof = (await getJson(
      `https://discord.com/api/v9/users/${id}/profile?with_mutual_guilds=true&with_mutual_friends_count=true`,
      token,
      superProps
    )) as Record<string, unknown> | null
    if (prof) {
      const up = prof['user_profile'] as Record<string, unknown> | undefined
      if (up) {
        if (typeof up['bio'] === 'string') bio = up['bio'] as string
        if (typeof up['pronouns'] === 'string') pronouns = up['pronouns'] as string
        if (typeof up['banner'] === 'string') banner = up['banner'] as string
      }
    }
  }

  const avatarHash = typeof me['avatar'] === 'string' ? (me['avatar'] as string) : null
  const avatar =
    id && avatarHash
      ? `${CDN}/avatars/${id}/${avatarHash}.${avatarHash.startsWith('a_') ? 'gif' : 'png'}?size=128`
      : null
  const bannerUrl =
    id && banner
      ? `${CDN}/banners/${id}/${banner}.${banner.startsWith('a_') ? 'gif' : 'png'}?size=480`
      : null

  const publicFlags = typeof me['public_flags'] === 'number' ? (me['public_flags'] as number) : 0
  const premium = typeof me['premium_type'] === 'number' ? (me['premium_type'] as number) : 0

  const prog = await badgeProgress(token)
  let gameTime = prog.game_time ?? { tier: null, value: null }
  let variety = prog.variety ?? { tier: null, value: null }
  if (gameTime.value == null && variety.value == null) {
    const fb = await statsFallback(token)
    if (gameTime.value == null && fb.game_time != null) gameTime = { tier: gameTime.tier, value: fb.game_time }
    if (variety.value == null && fb.variety != null) variety = { tier: variety.tier, value: fb.variety }
  }
  const streaming = prog.streaming ?? { tier: null, value: null }

  return {
    id,
    username: typeof me['username'] === 'string' ? (me['username'] as string) : null,
    globalName: typeof me['global_name'] === 'string' ? (me['global_name'] as string) : null,
    avatar,
    banner: bannerUrl,
    accentColor: typeof me['accent_color'] === 'number' ? (me['accent_color'] as number) : null,
    bio,
    pronouns,
    createdAt: id ? snowflakeDate(id) : null,
    nitro: NITRO[premium] ?? null,
    flags: decodeFlags(publicFlags),
    orbs: [
      buildOrb('game_time', gameTime.value, gameTime.tier),
      buildOrb('variety', variety.value, variety.tier),
      buildOrb('streaming', streaming.value, streaming.tier)
    ]
  }
}
