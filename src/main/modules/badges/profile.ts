// Read-only account mirror: assembles the profile + the three activity "orbs"
// the UI shows on the right. Ported from spoof-discord-badges' profile code.
import type {
  BgBadge,
  BgFlag,
  BgFrame,
  BgGuildTag,
  BgNameplate,
  BgNameStyle,
  BgOrb,
  BgOrbKey,
  BgProfile
} from '@shared/badges'
import { ACTIVITY, BADGES_URL, FLAGS, ME_PLAIN, NITRO, STATS_URL, USER_AGENT, snowflakeDate } from './science'
import { LOCALE } from '../../discord/clientIdentity'

const CDN = 'https://cdn.discordapp.com'

/** Pull the avatar-decoration asset hash from a user object, if any. */
function decorationOf(obj: Record<string, unknown>): string | null {
  const d = obj['avatar_decoration_data']
  if (d && typeof d === 'object') {
    const asset = (d as Record<string, unknown>)['asset']
    if (typeof asset === 'string' && asset) return asset
  }
  return null
}

/** Pull the collectible nameplate from a user object, if any. */
function nameplateOf(obj: Record<string, unknown>): BgNameplate | null {
  const c = obj['collectibles']
  if (!c || typeof c !== 'object') return null
  const np = (c as Record<string, unknown>)['nameplate']
  if (!np || typeof np !== 'object') return null
  const asset = (np as Record<string, unknown>)['asset']
  if (typeof asset !== 'string' || !asset) return null
  const label = (np as Record<string, unknown>)['label']
  const palette = (np as Record<string, unknown>)['palette']
  // Collectible assets live under /assets/collectibles/<asset> (asset ends with
  // a slash): asset.webm is the animated art, static.png the still fallback.
  const base = `${CDN}/assets/collectibles/${asset}`
  return {
    url: `${base}asset.webm`,
    still: `${base}static.png`,
    label: typeof label === 'string' ? label : null,
    palette: typeof palette === 'string' ? palette : null
  }
}

/**
 * The profile-effect sku attached to a profile. Discord returns the effect as
 * `profile_effect: { sku_id }` (not an `id`), so we key off the sku.
 */
function effectSkuOf(prof: Record<string, unknown>, up: Record<string, unknown> | undefined): string | null {
  for (const src of [up, prof]) {
    const pe = src?.['profile_effect']
    if (pe && typeof pe === 'object') {
      const o = pe as Record<string, unknown>
      for (const k of ['sku_id', 'skuId', 'id']) {
        if (typeof o[k] === 'string' && o[k]) return o[k] as string
      }
    }
    const eid = src?.['effect_id']
    if (typeof eid === 'string' && eid) return eid
  }
  return null
}

/**
 * Resolve a profile-effect sku to its animated asset + a static fallback the
 * way the Discord client does: `GET /collectibles-products/{sku}` returns a
 * product whose `items` carry a profile-effect entry (the one with an `effects`
 * array). The effect layers' `src` are full CDN APNG URLs; the still comes from
 * `staticFrameSrc`/`reducedMotionSrc`/`thumbnailPreviewSrc`.
 */
async function fetchEffect(
  token: string,
  sku: string,
  superProps: string
): Promise<{ animated: string | null; still: string | null }> {
  const data = await getJson(
    `https://discord.com/api/v9/collectibles-products/${sku}`,
    token,
    superProps
  )
  // The response is a product object (with `items`), tolerate an array of them.
  const products = Array.isArray(data) ? data : data ? [data] : []
  const items: Record<string, unknown>[] = []
  for (const p of products) {
    if (p && typeof p === 'object' && Array.isArray((p as Record<string, unknown>)['items']))
      items.push(...((p as Record<string, unknown>)['items'] as Record<string, unknown>[]))
  }
  // The profile-effect item is the one carrying animation layers.
  const item = items.find((it) => Array.isArray(it['effects']))
  if (!item) return { animated: null, still: null }
  const effects = item['effects'] as Record<string, unknown>[]
  // Prefer the looping layer; else the first.
  const loop = effects.find((e) => e['loop'] === true) ?? effects[0]
  const animated = loop && typeof loop['src'] === 'string' ? (loop['src'] as string) : null
  const still =
    (typeof item['staticFrameSrc'] === 'string' && item['staticFrameSrc']) ||
    (typeof item['reducedMotionSrc'] === 'string' && item['reducedMotionSrc']) ||
    (typeof item['thumbnailPreviewSrc'] === 'string' && item['thumbnailPreviewSrc']) ||
    null
  return { animated, still: typeof still === 'string' ? still : null }
}

/** Read the equipped Display Name Style ({font_id, effect_id, colors}). */
function nameStyleOf(obj: Record<string, unknown> | undefined): BgNameStyle | null {
  const s = obj?.['display_name_styles']
  if (!s || typeof s !== 'object') return null
  const o = s as Record<string, unknown>
  const fontId = typeof o['font_id'] === 'number' ? (o['font_id'] as number) : 0
  const effectId = typeof o['effect_id'] === 'number' ? (o['effect_id'] as number) : 0
  const colors = Array.isArray(o['colors'])
    ? (o['colors'] as unknown[]).filter((c): c is number => typeof c === 'number')
    : []
  if (!colors.length && !fontId && !effectId) return null
  return { fontId, effectId, colors }
}

/** Read the guild "tag" identity (COZY-style badge) from clan/primary_guild. */
function guildTagOf(obj: Record<string, unknown> | undefined): BgGuildTag | null {
  for (const key of ['clan', 'primary_guild']) {
    const c = obj?.[key]
    if (c && typeof c === 'object') {
      const o = c as Record<string, unknown>
      if (o['identity_enabled'] === true && typeof o['tag'] === 'string' && o['tag']) {
        const gid = typeof o['identity_guild_id'] === 'string' ? (o['identity_guild_id'] as string) : null
        const badgeHash = typeof o['badge'] === 'string' ? (o['badge'] as string) : null
        const badge = gid && badgeHash ? `${CDN}/guild-tag-badges/${gid}/${badgeHash}.png?size=24` : null
        return { tag: o['tag'] as string, badge }
      }
    }
  }
  return null
}

/** The profile-frame sku, read from user_profile.collectibles (a type-tagged array). */
function frameSkuOf(up: Record<string, unknown> | undefined): string | null {
  const c = up?.['collectibles']
  if (!Array.isArray(c)) return null
  for (const it of c as Record<string, unknown>[]) {
    if (it && it['type'] === 3 && typeof it['sku_id'] === 'string') return it['sku_id'] as string
  }
  return null
}

/** Recursively find the first http(s) string in a value (for layer asset URLs). */
function firstUrl(v: unknown): string | null {
  if (typeof v === 'string') return /^https?:\/\//.test(v) ? v : null
  if (Array.isArray(v)) {
    for (const x of v) {
      const u = firstUrl(x)
      if (u) return u
    }
  } else if (v && typeof v === 'object') {
    for (const x of Object.values(v as Record<string, unknown>)) {
      const u = firstUrl(x)
      if (u) return u
    }
  }
  return null
}

/** Resolve a profile-frame sku to its ordered layer images + overflow metrics. */
async function fetchFrame(token: string, sku: string, superProps: string): Promise<BgFrame | null> {
  const data = await getJson(
    `https://discord.com/api/v9/collectibles-products/${sku}`,
    token,
    superProps
  )
  const products = Array.isArray(data) ? data : data ? [data] : []
  const items: Record<string, unknown>[] = []
  for (const p of products) {
    if (p && typeof p === 'object' && Array.isArray((p as Record<string, unknown>)['items']))
      items.push(...((p as Record<string, unknown>)['items'] as Record<string, unknown>[]))
  }
  const item = items.find((it) => it['type'] === 3 || Array.isArray(it['layers']))
  if (!item) return null
  const rawLayers = Array.isArray(item['layers']) ? (item['layers'] as Record<string, unknown>[]) : []
  const num = (v: unknown, d: number): number => (typeof v === 'number' ? v : d)
  const layers: BgFrame['layers'] = []
  for (const L of rawLayers) {
    const direct = firstUrl(L)
    const id = typeof L['id'] === 'string' ? (L['id'] as string) : null
    // Layers carry only an asset id; build the shop CDN url (no direct url given).
    const src = direct ?? (id ? `${CDN}/media/v1/collectibles-shop/${sku}/${id}/static` : null)
    if (!src) continue
    const z: 'front' | 'back' = L['order'] === 'back' ? 'back' : 'front'
    const anchor: 'top' | 'bottom' = L['anchor'] === 'bottom' ? 'bottom' : 'top'
    layers.push({ src, z, anchor })
  }
  if (!layers.length) return null
  return {
    layers,
    innerWidth: num(item['inner_width'], 1200),
    overflowTop: num(item['overflow_top'], 0),
    overflowBottom: num(item['overflow_bottom'], 0),
    overflowHorizontal: num(item['overflow_horizontal'], 0)
  }
}

async function getJson(url: string, token: string, superProps = ''): Promise<unknown> {
  if (!token) return null
  const headers: Record<string, string> = {
    authorization: token, 'user-agent': USER_AGENT, accept: '*/*', 'x-discord-locale': LOCALE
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
  let accentFromProfile: number | null = null
  let themeColors: [number, number] | null = null
  let decorationAsset: string | null = decorationOf(me)
  let nameplate: BgNameplate | null = nameplateOf(me)
  let nameStyle: BgNameStyle | null = nameStyleOf(me)
  let guildTag: BgGuildTag | null = guildTagOf(me)
  let effectSku: string | null = null
  let frameSku: string | null = null
  const badges: BgBadge[] = []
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
        if (typeof up['accent_color'] === 'number') accentFromProfile = up['accent_color'] as number
        const tc = up['theme_colors']
        if (Array.isArray(tc) && typeof tc[0] === 'number' && typeof tc[1] === 'number')
          themeColors = [tc[0], tc[1]]
      }
      effectSku = effectSkuOf(prof, up)
      frameSku = frameSkuOf(up)
      // The profile's user object can carry cosmetics the /@me call lacked.
      const pu = prof['user'] as Record<string, unknown> | undefined
      if (pu) {
        if (!decorationAsset) decorationAsset = decorationOf(pu)
        if (!nameplate) nameplate = nameplateOf(pu)
        if (!nameStyle) nameStyle = nameStyleOf(pu)
        if (!guildTag) guildTag = guildTagOf(pu)
      }
      // Real Discord badges with their proper icons + tooltips.
      const seen = new Set<string>()
      for (const b of Array.isArray(prof['badges']) ? (prof['badges'] as Record<string, unknown>[]) : []) {
        const icon = typeof b['icon'] === 'string' ? (b['icon'] as string) : ''
        const label = typeof b['description'] === 'string' ? (b['description'] as string) : ''
        const bid = typeof b['id'] === 'string' ? (b['id'] as string) : icon
        if (!icon || seen.has(bid)) continue
        seen.add(bid)
        badges.push({ icon: `${CDN}/badge-icons/${icon}.png?size=48`, label })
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

  const decoration = decorationAsset
    ? `${CDN}/avatar-decoration-presets/${decorationAsset}.png?size=96&passthrough=true`
    : null

  // Animated profile effect (the butterfly / sparkles overlay). Needs a second
  // call to map the id onto its asset; skipped entirely when there is no effect.
  let effect: string | null = null
  let effectStatic: string | null = null
  if (effectSku) {
    const e = await fetchEffect(token, effectSku, superProps)
    effect = e.animated ?? e.still
    effectStatic = e.still
  }

  // Profile frame (type-3 collectible) wrapping the whole card.
  const frame: BgFrame | null = frameSku ? await fetchFrame(token, frameSku, superProps) : null

  const publicFlags = typeof me['public_flags'] === 'number' ? (me['public_flags'] as number) : 0
  const premium = typeof me['premium_type'] === 'number' ? (me['premium_type'] as number) : 0
  const accentColor =
    typeof me['accent_color'] === 'number' ? (me['accent_color'] as number) : accentFromProfile

  // Mirror the original spoofer's _refresh_progress: ALWAYS fetch the stats
  // endpoint (the real source of game-time hours + variety count) and prefer it,
  // then fall back to the badges-endpoint value, then synthesise 0 / top-threshold
  // from the tier when a badge entry exists but carries no value.
  const stats = await statsFallback(token)
  const prog = await badgeProgress(token)
  const resolveOrb = (key: BgOrbKey, statVal: number | null): { value: number | null; tier: number | null } => {
    const entry = prog[key] as { tier: number | null; value: number | null } | undefined
    let value: number | null = statVal
    if (value == null) value = entry?.value ?? null
    if (value == null && entry) {
      const th = ACTIVITY[key][2].map(([t]) => t)
      value = entry.tier === th.length ? th[th.length - 1] : 0
    }
    return { value, tier: entry?.tier ?? null }
  }
  const gameTime = resolveOrb('game_time', stats.game_time)
  const variety = resolveOrb('variety', stats.variety)
  const streaming = resolveOrb('streaming', null)

  return {
    id,
    username: typeof me['username'] === 'string' ? (me['username'] as string) : null,
    globalName: typeof me['global_name'] === 'string' ? (me['global_name'] as string) : null,
    avatar,
    decoration,
    banner: bannerUrl,
    accentColor,
    themeColors,
    effect,
    effectStatic,
    nameplate,
    nameStyle,
    frame,
    guildTag,
    bio,
    pronouns,
    createdAt: id ? snowflakeDate(id) : null,
    nitro: NITRO[premium] ?? null,
    badges,
    flags: decodeFlags(publicFlags),
    orbs: [
      buildOrb('game_time', gameTime.value, gameTime.tier),
      buildOrb('variety', variety.value, variety.tier),
      buildOrb('streaming', streaming.value, streaming.tier)
    ]
  }
}