import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react'
import { Award, Cookie, Fingerprint, Gamepad2, Gauge, Play, RefreshCw, Radio, Square, Trash2, Upload } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, ConsoleBox, EmptyState, PageHeader, SectionTitle } from '../components/ui'
import { TokenPicker, TokenWarning } from '../components/TokenPicker'
import type { BgImport, BgNameStyle, BgOrb, BgPresence, BgProfile, BgState } from '@shared/badges'

// Discord's default avatar for accounts without one (keeps the mirror from
// showing a broken image).
const DEFAULT_AVATAR = 'https://cdn.discordapp.com/embed/avatars/0.png'

function Orb({ orb }: { orb: BgOrb }): ReactNode {
  const { t } = useApp()
  const v = orb.value
  // Match the original spoofer: the bar is progress WITHIN the current tier band,
  // i.e. (value - floor) / (nextThreshold - floor), not value / nextThreshold.
  let pct = 0
  let remaining: number | null = null
  if (v != null) {
    if (orb.nextThreshold != null && orb.nextThreshold > 0) {
      const floor = orb.thresholds.filter((x) => x <= v).pop() ?? 0
      const span = orb.nextThreshold - floor
      pct = span > 0 ? Math.max(0, Math.min(100, Math.round(((v - floor) / span) * 100))) : 0
      remaining = Math.max(0, Math.round(orb.nextThreshold - v))
    } else {
      pct = 100 // top tier reached
    }
  }
  const maxed = v != null && orb.nextThreshold == null
  return (
    <div className="panel p-3">
      <div className="flex items-baseline justify-between">
        <span className="text-[12px] font-semibold text-ink">{orb.label}</span>
        <span className="grad-text text-[15px] font-bold">
          {v != null ? Math.round(v).toLocaleString() : '-'}
          <span className="ml-0.5 text-[10px] font-normal text-faint">{orb.unit}</span>
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-raised">
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${pct}%`, background: 'linear-gradient(90deg, rgb(var(--accent)), rgb(var(--accent-2)))' }}
        />
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2 text-[10.5px]">
        <span className="text-accent">{orb.tierName ?? (orb.tier ? t('bg.tier', { n: orb.tier }) : '-')}</span>
        {remaining != null && orb.nextName ? (
          <span className="text-faint">{t('bg.remaining', { v: remaining, u: orb.unit, name: orb.nextName })}</span>
        ) : maxed ? (
          <span className="text-ok">✓ {t('bg.maxed')}</span>
        ) : null}
      </div>
    </div>
  )
}

const CDN = 'https://cdn.discordapp.com'
const openExternal = (url: string): void => {
  window.open(url, '_blank', 'noopener,noreferrer')
}
const hex = (n: number): string => `#${(n >>> 0).toString(16).padStart(6, '0').slice(-6)}`
// Scale each channel of a packed RGB int (f<1 darkens) → used so the themed card
// body stays dark while the display name shows the full, brighter theme gradient.
const shade = (n: number, f: number): string =>
  `rgb(${Math.round(((n >> 16) & 255) * f)},${Math.round(((n >> 8) & 255) * f)},${Math.round((n & 255) * f)})`

// Discord "Display Name Style" font ids → closest web font (loaded from Google
// Fonts in index.html). Proprietary faces are approximated; id 11 = gg sans = default.
const DNS_FONTS: Record<number, string> = {
  3: "'Cherry Bomb One', cursive",
  4: "'Chicle', cursive",
  6: "'MuseoModerno', cursive",
  7: "'MedievalSharp', cursive",
  8: "'Pixelify Sans', sans-serif",
  10: "'Pirata One', 'UnifrakturMaguntia', cursive",
  12: "'Zilla Slab', serif",
  13: "'Playpen Sans', cursive",
  14: "'Orbitron', sans-serif",
  15: "'New Rocker', cursive",
  16: "'Kalam', cursive"
}

// Build the CSS for a display-name-style collectible (font + colour + effect).
function nameStyleCss(ns: BgNameStyle): CSSProperties {
  const cols = ns.colors.map(hex)
  const c0 = cols[0] ?? '#ffffff'
  const base: CSSProperties = { display: 'inline-block', maxWidth: '100%' }
  if (DNS_FONTS[ns.fontId]) base.fontFamily = DNS_FONTS[ns.fontId]
  const gradient = (): CSSProperties =>
    cols.length >= 2
      ? {
          ...base,
          backgroundImage: `linear-gradient(90deg, ${cols.join(', ')})`,
          WebkitBackgroundClip: 'text',
          backgroundClip: 'text',
          color: 'transparent',
          WebkitTextFillColor: 'transparent'
        }
      : { ...base, color: c0 }
  switch (ns.effectId) {
    case 2: // GRADIENT
    case 7: // PRISM
    case 8: // GUMMY
      return gradient()
    case 3: // NEON
      return { ...base, color: c0, textShadow: `0 0 6px ${c0}, 0 0 12px ${c0}` }
    case 6: // GLOW
      return { ...base, color: c0, textShadow: `0 0 8px ${c0}, 0 0 2px ${c0}` }
    case 4: // TOON, bright fill with a dark cartoon outline
      return {
        ...base,
        color: c0,
        WebkitTextStroke: '1px rgba(0,0,0,0.85)',
        paintOrder: 'stroke fill',
        textShadow: '0 1px 1px rgba(0,0,0,0.45)'
      } as CSSProperties
    case 5: // POP
      return { ...base, color: c0, textShadow: '1.5px 1.5px 0 rgba(0,0,0,0.55)' }
    case 1: // SOLID
    default:
      return { ...base, color: c0 }
  }
}

// Inline rules, tried by earliest match. Each may recurse into its inner text so
// e.g. a link or emote inside **bold** still renders.
type Rule = { re: RegExp; node: (m: RegExpExecArray, inner: (s: string) => ReactNode[]) => ReactNode }
const RULES: Rule[] = [
  { re: /<(a)?:(\w+):(\d+)>/, node: (m) => (
      <img key="e" src={`${CDN}/emojis/${m[3]}.${m[1] ? 'gif' : 'png'}?size=32`} alt={`:${m[2]}:`} title={`:${m[2]}:`}
           className="inline-block size-[1.35em] align-[-0.25em]" />
    ) },
  { re: /<a?:?#(\d+)>|<#(\d+)>/, node: () => <span className="rounded bg-accent/15 px-1 text-accent-fg">#salon</span> },
  { re: /<@[!&]?(\d+)>/, node: () => <span className="rounded bg-accent/15 px-1 text-accent-fg">@membre</span> },
  { re: /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/, node: (m, inner) => (
      <a key="l" onClick={(e) => { e.preventDefault(); openExternal(m[2]) }} href={m[2]}
         className="cursor-pointer text-accent-fg underline decoration-accent/40 underline-offset-2 hover:decoration-accent">{inner(m[1])}</a>
    ) },
  { re: /\|\|([\s\S]+?)\|\|/, node: (m, inner) => (
      <span className="rounded bg-black/60 px-1 text-transparent transition-colors hover:text-ink">{inner(m[1])}</span>
    ) },
  { re: /`([^`\n]+?)`/, node: (m) => <code className="rounded bg-black/40 px-1 py-0.5 font-mono text-[0.9em] text-ink">{m[1]}</code> },
  { re: /\*\*([\s\S]+?)\*\*/, node: (m, inner) => <strong className="font-semibold text-ink">{inner(m[1])}</strong> },
  { re: /__([\s\S]+?)__/, node: (m, inner) => <span className="underline">{inner(m[1])}</span> },
  { re: /~~([\s\S]+?)~~/, node: (m, inner) => <span className="line-through">{inner(m[1])}</span> },
  { re: /(?:\*([^*\n]+?)\*|_([^_\n]+?)_)/, node: (m, inner) => <em className="italic">{inner(m[1] ?? m[2])}</em> },
  { re: /(https?:\/\/[^\s<]+)/, node: (m) => (
      <a key="u" onClick={(e) => { e.preventDefault(); openExternal(m[1]) }} href={m[1]}
         className="cursor-pointer break-all text-accent-fg underline decoration-accent/40 underline-offset-2 hover:decoration-accent">{m[1]}</a>
    ) }
]

const withBreaks = (s: string, k: string): ReactNode[] =>
  s.split('\n').flatMap((line, i) => (i === 0 ? [line] : [<br key={`${k}-br${i}`} />, line]))

function parseInline(text: string, depth = 0): ReactNode[] {
  if (!text) return []
  if (depth > 8) return [text]
  let best: { rule: Rule; m: RegExpExecArray } | null = null
  for (const rule of RULES) {
    const m = new RegExp(rule.re.source, rule.re.flags).exec(text)
    if (m && (!best || m.index < best.m.index)) best = { rule, m }
  }
  if (!best) return withBreaks(text, `t${depth}`)
  const { rule, m } = best
  const out: ReactNode[] = []
  if (m.index > 0) out.push(...withBreaks(text.slice(0, m.index), `p${depth}`))
  out.push(<span key={`n${depth}-${m.index}`}>{rule.node(m, (s) => parseInline(s, depth + 1))}</span>)
  out.push(...parseInline(text.slice(m.index + m[0].length), depth))
  return out
}

function BioText({ text }: { text: string }): ReactNode {
  return <p className="mt-2 text-[12.5px] leading-relaxed text-muted [word-break:break-word]">{parseInline(text)}</p>
}

const STATUS_COLOR: Record<string, string> = {
  online: '#23a55a',
  idle: '#f0b232',
  dnd: '#f23f43',
  offline: '#80848e'
}

function ProfileMirror({ profile, presence }: { profile: BgProfile; presence: BgPresence | null }): ReactNode {
  const { t } = useApp()
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const [cardW, setCardW] = useState(0)
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) setCardW(e.contentRect.width)
    })
    ro.observe(el)
    setCardW(el.getBoundingClientRect().width)
    return () => ro.disconnect()
  }, [])
  // A frame layer is designed at innerWidth px and overflows the card by the
  // overflow metrics (same units); scale it all to the live card width.
  const frameLayerStyle = (anchor: 'top' | 'bottom'): CSSProperties => {
    const f = profile.frame
    if (!f || cardW <= 0) return { display: 'none' }
    const ratio = cardW / f.innerWidth
    const widthPx = (f.innerWidth + 2 * f.overflowHorizontal) * ratio
    const s: CSSProperties = {
      position: 'absolute',
      width: widthPx,
      height: 'auto',
      left: (cardW - widthPx) / 2
    }
    if (anchor === 'top') s.top = -(f.overflowTop * ratio)
    else s.bottom = -(f.overflowBottom * ratio)
    return s
  }
  const name = profile.globalName || profile.username || '-'
  const status = presence && presence.link === 'live' ? presence.status : null
  const statusColor = STATUS_COLOR[status ?? 'offline']
  const customEmojiUrl =
    presence?.customEmoji?.id
      ? `${CDN}/emojis/${presence.customEmoji.id}.${presence.customEmoji.animated ? 'gif' : 'png'}?size=24`
      : null
  const bannerStyle = profile.banner
    ? { backgroundImage: `url(${profile.banner})`, backgroundSize: 'cover', backgroundPosition: 'center' }
    : profile.themeColors
      ? { background: `linear-gradient(120deg, ${hex(profile.themeColors[0])}, ${hex(profile.themeColors[1])})` }
      : profile.accentColor != null
        ? { background: `linear-gradient(120deg, ${hex(profile.accentColor)}, rgb(var(--accent-2) / 0.5))` }
        : { background: 'linear-gradient(120deg, rgb(var(--accent) / 0.5), rgb(var(--accent-2) / 0.4))' }
  // Theme colours tint the whole card body (not just the banner), like Discord -
  // darkened so the effect overlay and the brighter display name stand out.
  const cardBg = profile.themeColors
    ? { background: `linear-gradient(180deg, ${shade(profile.themeColors[0], 0.4)}, ${shade(profile.themeColors[1], 0.32)})` }
    : profile.accentColor != null
      ? { background: `linear-gradient(180deg, ${shade(profile.accentColor, 0.4)}, rgb(var(--surface)))` }
      : null
  // The display name stays white/bright for legibility, on Discord the theme
  // colours tint the card background (above), NOT the name. The darker theme
  // colour is near-black, so clipping it into the text would make it vanish.
  const frameBack = profile.frame?.layers.filter((L) => L.z === 'back') ?? []
  const frameFront = profile.frame?.layers.filter((L) => L.z === 'front') ?? []
  // Reserve room for the frame's top/bottom overflow so the wings don't cover the
  // "Profil" title above or the Refresh button below.
  const fRatio = profile.frame && cardW > 0 ? cardW / profile.frame.innerWidth : 0
  const framePad: CSSProperties = profile.frame
    ? {
        marginTop: profile.frame.overflowTop * fRatio,
        marginBottom: profile.frame.overflowBottom * fRatio
      }
    : {}
  return (
    <div className="relative" ref={wrapRef} style={framePad}>
      {/* frame layers that sit BEHIND the card (visible only where they overflow) */}
      {cardW > 0 &&
        frameBack.map((L, i) => (
          <img
            key={`fb${i}`}
            src={L.src}
            alt=""
            aria-hidden
            className="pointer-events-none z-0 max-w-none"
            style={frameLayerStyle(L.anchor)}
            onError={(e) => (e.currentTarget.style.display = 'none')}
          />
        ))}
    <Card className="relative z-10 flex min-h-[540px] flex-col overflow-hidden !p-0">
      {cardBg && <div className="pointer-events-none absolute inset-0" style={cardBg} aria-hidden />}
      <div className="relative z-10 h-24 w-full bg-raised" style={bannerStyle} />
      {/* animated profile effect (butterfly / sparkles), over the card, inert */}
      {profile.effect && (
        <img
          src={profile.effect}
          alt=""
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 z-20 h-full w-full object-cover object-top"
          onError={(e) => {
            if (profile.effectStatic && e.currentTarget.src !== profile.effectStatic)
              e.currentTarget.src = profile.effectStatic
            else e.currentTarget.style.display = 'none'
          }}
        />
      )}
      <div className="relative z-10 flex flex-1 flex-col px-4 pb-4">
        {/* avatar (with decoration) overlapping the banner; badges to its right */}
        <div className="flex items-end justify-between">
          <div className="relative -mt-10 size-20 shrink-0">
            <img
              src={profile.avatar ?? DEFAULT_AVATAR}
              alt=""
              onError={(e) => {
                if (e.currentTarget.src !== DEFAULT_AVATAR) e.currentTarget.src = DEFAULT_AVATAR
              }}
              className={cx(
                'size-20 rounded-full bg-raised object-cover',
                // the decoration provides its own frame, so drop the ring when present
                !profile.decoration && 'border-[3px] border-surface'
              )}
            />
            {profile.decoration && (
              // Discord overlays the decoration at the SAME box as the avatar; the
              // preset PNG already carries the transparent ring around the hole.
              <img
                src={profile.decoration}
                alt=""
                aria-hidden
                className="pointer-events-none absolute inset-0 h-full w-full"
              />
            )}
            {/* live presence dot, only when the gateway is connected */}
            {status && (
              <span
                title={t(`bg.status.${status}`)}
                className="absolute bottom-0.5 right-0.5 size-[18px] rounded-full border-[3px] border-surface"
                style={{ backgroundColor: statusColor }}
              />
            )}
          </div>
          {profile.badges.length > 0 && (
            <div className="mb-1 flex max-w-[210px] flex-wrap items-center justify-end gap-1 rounded-xl border border-white/10 bg-black/40 px-1.5 py-1 backdrop-blur-sm">
              {profile.badges.map((b) => (
                <img
                  key={b.icon}
                  src={b.icon}
                  alt={b.label}
                  title={b.label}
                  className="size-3.5"
                  onError={(e) => (e.currentTarget.style.display = 'none')}
                />
              ))}
            </div>
          )}
        </div>

        {/* identity, sits BELOW the banner, never overlapping it */}
        <div className="mt-3">
          {/* the nameplate is the BACKGROUND of the whole identity block, like
              Discord: name/tag on top, @username + pronouns below, art on the right */}
          <div
            className={cx(
              'relative flex flex-col justify-center gap-0',
              profile.nameplate && 'w-full max-w-[310px] overflow-hidden rounded-lg px-3.5 py-1.5 ring-1 ring-white/10'
            )}
            title={profile.nameplate?.label ?? undefined}
          >
            {profile.nameplate && (
              <>
                <video
                  src={profile.nameplate.url}
                  poster={profile.nameplate.still}
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                />
                {/* readability scrim: dark under the text, clear over the art */}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/75 via-black/40 to-transparent" />
              </>
            )}
            <div className="relative z-10 flex min-w-0 items-center gap-2">
              <span
                className="min-w-0 truncate py-0.5 text-[17px] font-bold leading-snug text-white"
                style={profile.nameStyle ? nameStyleCss(profile.nameStyle) : undefined}
              >
                {name}
              </span>
              {profile.pronouns && (
                <span className="shrink-0 text-[11px] text-white/70">{profile.pronouns}</span>
              )}
              {profile.guildTag && (
                <span className="chip inline-flex shrink-0 items-center gap-1 border-white/10 bg-black/45 text-ink">
                  {profile.guildTag.badge && (
                    <img
                      src={profile.guildTag.badge}
                      alt=""
                      className="size-3.5"
                      onError={(e) => (e.currentTarget.style.display = 'none')}
                    />
                  )}
                  {profile.guildTag.tag}
                </span>
              )}
              {profile.nitro && (
                <span className="chip shrink-0 bg-accent/15 text-accent">{profile.nitro}</span>
              )}
            </div>
            {profile.username && name !== profile.username && (
              <div className="relative z-10 truncate text-[12px] text-faint">@{profile.username}</div>
            )}
          </div>
        </div>

        {/* live presence: custom status + current activity (gateway) */}
        {presence && presence.link === 'live' && (presence.customStatus || presence.activity) && (
          <div className="mt-2 space-y-1">
            {presence.customStatus && (
              <div className="flex items-center gap-1.5 text-[12px] text-muted">
                {customEmojiUrl ? (
                  <img src={customEmojiUrl} alt="" className="size-[15px] shrink-0" />
                ) : presence.customEmoji?.name ? (
                  <span className="shrink-0">{presence.customEmoji.name}</span>
                ) : null}
                <span className="truncate">{presence.customStatus}</span>
              </div>
            )}
            {presence.activity && (
              <div className="truncate text-[12px] text-accent">
                {t('bg.playing', { name: presence.activity })}
              </div>
            )}
          </div>
        )}
        {presence && presence.link === 'connecting' && (
          <div className="mt-2 text-[11px] text-faint">{t('bg.status.connecting')}</div>
        )}

        {profile.bio && <BioText text={profile.bio} />}

        {/* flag fallbacks only when the real badge icons weren't returned */}
        {profile.badges.length === 0 && profile.flags.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {profile.flags.map((f) => (
              <span key={f.label} className="chip text-muted" title={f.label}>
                {f.glyph} {f.label}
              </span>
            ))}
          </div>
        )}
        {profile.createdAt && <div className="mt-auto pt-3 text-[10.5px] text-faint">Discord · {profile.createdAt}</div>}
      </div>
    </Card>
      {/* frame layers that sit IN FRONT of the card (butterfly wings, etc.) */}
      {cardW > 0 &&
        frameFront.map((L, i) => (
          <img
            key={`ff${i}`}
            src={L.src}
            alt=""
            aria-hidden
            className="pointer-events-none z-30 max-w-none"
            style={frameLayerStyle(L.anchor)}
            onError={(e) => (e.currentTarget.style.display = 'none')}
          />
        ))}
    </div>
  )
}

export function Badges(): ReactNode {
  const { t, vault } = useApp()
  const [s, setS] = useState<BgState | null>(null)
  const [busy, setBusy] = useState(false)
  const [cookie, setCookie] = useState('')
  const [fpBusy, setFpBusy] = useState(false)
  const [gCount, setGCount] = useState(20)
  const [gHours, setGHours] = useState(40)
  const [pCount, setPCount] = useState(50)
  const [sHours, setSHours] = useState(20)
  const [live, setLive] = useState(false)
  const [iCount, setICount] = useState(3)
  const [dragging, setDragging] = useState(false)
  const logRef = useRef<HTMLDivElement | null>(null)

  const refresh = (): void => {
    window.badges.getState().then(setS)
  }
  useEffect(() => {
    refresh()
    return window.badges.onEvent(setS)
  }, [])
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [s?.logs.length])

  const connect = async (opts: { vaultId?: string; token?: string }): Promise<void> => {
    setBusy(true)
    try {
      const r = await window.badges.useToken(opts)
      if (!r.ok) alert(t('bg.err.generic', { msg: r.error ?? '' }))
      refresh()
    } finally {
      setBusy(false)
    }
  }

  // Label for a connected account: the vault entry's name, or the live user for
  // a pasted (raw) token.
  const acctLabel = (id: string, user: string | null): string => {
    if (id.startsWith('raw:')) return user || t('tok.paste')
    const v = vault.find((x) => x.id === id)
    return v?.username || v?.label || user || id.slice(0, 8)
  }

  const pickFingerprint = async (): Promise<void> => {
    const path = await window.badges.pickExe()
    if (!path) return
    setFpBusy(true)
    try {
      const r = await window.badges.setFingerprint({ path })
      if (!r.ok) alert(t('bg.err.generic', { msg: r.error ?? '' }))
    } finally {
      setFpBusy(false)
    }
  }

  const importFile = async (file: File): Promise<void> => {
    try {
      const data = JSON.parse(await file.text()) as BgImport
      const r = await window.badges.importState(data)
      if (r.ok && r.state) setS(r.state)
      else alert(t('bg.importErr'))
    } catch {
      alert(t('bg.importErr'))
    }
  }

  const onDrop = (e: DragEvent): void => {
    e.preventDefault()
    setDragging(false)
    const file = e.dataTransfer.files[0]
    if (file) void importFile(file)
  }

  const guard = (): boolean => {
    if (!s?.hasCookie) {
      alert(t('bg.err.cookie'))
      return false
    }
    return true
  }

  const running = s?.running != null
  const profile = s?.profile

  return (
    <div
      className="relative space-y-6"
      onDragOver={(e) => {
        e.preventDefault()
        if (!dragging) setDragging(true)
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false)
      }}
      onDrop={onDrop}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center rounded-2xl border-2 border-dashed border-accent bg-bg/80 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-2 text-accent">
            <Upload className="size-8 animate-bounce" />
            <span className="text-[14px] font-semibold">{t('bg.drop')}</span>
          </div>
        </div>
      )}
      <PageHeader
        icon={<Award className="size-6" />}
        title={t('mod.badges.name')}
        subtitle={t('mod.badges.desc')}
        actions={
          s && (s.totals.games > 0 || s.totals.hours > 0 || s.totals.streamHours > 0) ? (
            <span className="chip border-line/15 text-muted">
              {t('bg.totals', { g: s.totals.games, h: Math.round(s.totals.hours), s: Math.round(s.totals.streamHours) })}
            </span>
          ) : undefined
        }
      />

      <TokenWarning />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
        {/* ---------------------------------------------------- left: controls */}
        <div className="space-y-5">
          {s && s.accounts.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {s.accounts.map((a) => {
                const activeAcct = a.running != null || a.streamLive || a.idleActive
                const shown = a.id === s.currentId
                return (
                  <button
                    key={a.id}
                    onClick={() => window.badges.setAccount(a.id).then(setS)}
                    className={cx(
                      'flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition',
                      shown
                        ? 'border-accent/60 bg-accent/10 text-ink'
                        : 'border-line/10 text-muted hover:border-line/25 hover:text-ink'
                    )}
                    title={activeAcct ? t('bg.acctActive') : undefined}
                  >
                    <span
                      className={cx(
                        'size-2 shrink-0 rounded-full',
                        activeAcct ? 'bg-ok shadow-[0_0_6px_var(--ok)]' : 'bg-line/30'
                      )}
                    />
                    {acctLabel(a.id, a.user)}
                  </button>
                )
              })}
            </div>
          )}
          <TokenPicker
            connected={!!s?.hasToken}
            connectedLabel={s?.user ? t('tok.connected', { user: s.user }) : ''}
            busy={busy}
            onConnect={connect}
            onDisconnect={() => window.badges.forget().then(setS)}
          />

          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-line/15 bg-white/[0.02] px-3 py-2 text-[11.5px] text-muted transition hover:border-accent/40 hover:text-ink">
            <Upload className="size-4 shrink-0 text-accent" />
            <span className="flex-1">{t('bg.importHint')}</span>
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void importFile(f)
                e.target.value = ''
              }}
            />
          </label>

          {s?.hasToken && (
            <>
              {/* cookie */}
              <Card className="space-y-2">
                <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                  <Cookie className="size-4 text-accent" /> {t('bg.cookie')}
                  {s.hasCookie && <span className="chip ml-auto border-ok/30 bg-ok/10 text-ok">{t('bg.cookieSet')}</span>}
                </div>
                <p className="text-[11px] text-faint">{t('bg.cookieHint')}</p>
                <div className="flex gap-2">
                  <input
                    className="input font-mono"
                    type="password"
                    placeholder="cf_clearance=…"
                    value={cookie}
                    onChange={(e) => setCookie(e.target.value)}
                  />
                  <button
                    className="btn-quiet shrink-0"
                    disabled={!cookie.trim()}
                    onClick={() => window.badges.setCookie(cookie.trim()).then(setS)}
                  >
                    {t('bg.cookieSave')}
                  </button>
                </div>
              </Card>

              {/* fingerprint */}
              <Card className="space-y-2">
                <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                  <Fingerprint className="size-4 text-accent" /> {t('bg.fp')}
                  <span className={cx('chip ml-auto', s.hasFingerprint ? 'border-ok/30 bg-ok/10 text-ok' : 'border-line/15 text-faint')}>
                    {s.hasFingerprint ? t('bg.fpSet') : t('bg.fpNone')}
                  </span>
                </div>
                <p className="text-[11px] text-faint">{t('bg.fpHint')}</p>
                <button className="btn-quiet w-full" disabled={fpBusy} onClick={pickFingerprint}>
                  <Fingerprint className={cx('size-4', fpBusy && 'animate-pulse')} />
                  {fpBusy ? t('bg.fpGen') + '…' : t('bg.fpPick')}
                </button>
              </Card>
            </>
          )}
        </div>

        {/* --------------------------------------------- right: profile + actions */}
        <div className="space-y-5">
          {s?.hasToken ? (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[340px_minmax(0,1fr)]">
                <div className="space-y-3">
                  <SectionTitle title={t('bg.profile')} />
                  {profile ? (
                    <ProfileMirror profile={profile} presence={s?.presence ?? null} />
                  ) : (
                    <Card>
                      <EmptyState icon={<Award className="size-7" />} text={t('bg.noProfile')} />
                    </Card>
                  )}
                  <button className="btn-ghost w-full" onClick={() => window.badges.refreshProfile().then(setS)}>
                    <RefreshCw className="size-4" /> {t('bg.refresh')}
                  </button>
                </div>

                <div className="space-y-3">
                  <SectionTitle title={t('bg.orbs')} />
                  {profile?.orbs.map((o) => <Orb key={o.key} orb={o} />)}
                </div>
              </div>

              {/* actions */}
              <SectionTitle title={t('bg.actions')} />
              <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                <Card className="space-y-2">
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                    <Gamepad2 className="size-4 text-accent" /> {t('bg.gameHours')}
                  </div>
                  <p className="text-[11px] text-faint">{t('bg.gameHoursDesc')}</p>
                  <label className="block text-[11px] text-muted">
                    {t('bg.count')}
                    <input type="number" min={1} className="input mt-1" value={gCount} onChange={(e) => setGCount(+e.target.value)} />
                  </label>
                  <label className="block text-[11px] text-muted">
                    {t('bg.hours')}
                    <input type="number" min={1} className="input mt-1" value={gHours} onChange={(e) => setGHours(+e.target.value)} />
                  </label>
                  <button
                    className="btn-primary w-full"
                    disabled={running}
                    onClick={() => guard() && window.badges.gameHours({ count: gCount, hours: gHours })}
                  >
                    <Play className="size-4" /> {s?.running === 'game_hours' ? t('bg.running') : t('bg.run')}
                  </button>
                </Card>

                <Card className="space-y-2">
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                    <Award className="size-4 text-accent" /> {t('bg.gamesPlayed')}
                  </div>
                  <p className="text-[11px] text-faint">{t('bg.gamesPlayedDesc')}</p>
                  <label className="block text-[11px] text-muted">
                    {t('bg.count')}
                    <input type="number" min={1} className="input mt-1" value={pCount} onChange={(e) => setPCount(+e.target.value)} />
                  </label>
                  <button
                    className="btn-primary w-full"
                    disabled={running}
                    onClick={() => guard() && window.badges.gamesPlayed({ count: pCount })}
                  >
                    <Play className="size-4" /> {s?.running === 'games_played' ? t('bg.running') : t('bg.run')}
                  </button>
                </Card>

                <Card className="space-y-2">
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                    <Radio className="size-4 text-accent" /> {t('bg.stream')}
                  </div>
                  <p className="text-[11px] text-faint">{t('bg.streamDesc')}</p>
                  <label className="block text-[11px] text-muted">
                    {t('bg.streamHours')}
                    <input type="number" min={1} className="input mt-1" value={sHours} onChange={(e) => setSHours(+e.target.value)} />
                  </label>
                  <label className="flex items-center gap-2 text-[12px] text-ink">
                    <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} /> {t('bg.live')}
                  </label>
                  {s?.running === 'stream' ? (
                    <button className="btn-quiet w-full text-danger" onClick={() => window.badges.stopStream()}>
                      <Square className="size-4" /> {t('bg.stop')}
                    </button>
                  ) : (
                    <button
                      className="btn-primary w-full"
                      disabled={running}
                      onClick={() => guard() && window.badges.stream({ hours: sHours, live })}
                    >
                      <Play className="size-4" /> {t('bg.run')}
                    </button>
                  )}
                </Card>
              </div>

              {/* Live Idle: the real-time Game Time method that still works */}
              <Card className="space-y-3 border-accent/30 bg-accent/[0.04]">
                <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                  <Gauge className="size-4 text-accent" /> {t('bg.liveIdle')}
                  <span className="chip border-accent/30 bg-accent/10 text-accent">{t('bg.recommended')}</span>
                </div>
                <p className="text-[11px] text-faint">{t('bg.liveIdleDesc')}</p>
                {s?.liveIdle?.active ? (
                  <div className="space-y-2">
                    <div className="text-[12px] text-ink">
                      {t('bg.liveActive')} <b>{(s.liveIdle.accruedHours ?? 0).toFixed(2)}h</b> ·{' '}
                      {s.liveIdle.games.map((g) => g.name).join(', ')}
                    </div>
                    <button className="btn-quiet w-full text-danger" onClick={() => window.badges.liveIdleStop().then(setS)}>
                      <Square className="size-4" /> {t('bg.liveStop')}
                    </button>
                  </div>
                ) : (
                  <div className="flex items-end gap-3">
                    <label className="block flex-1 text-[11px] text-muted">
                      {t('bg.liveCount')}
                      <input
                        type="number"
                        min={1}
                        max={5}
                        className="input mt-1"
                        value={iCount}
                        onChange={(e) => setICount(Math.min(5, Math.max(1, +e.target.value || 1)))}
                      />
                    </label>
                    <button
                      className="btn-primary flex-1"
                      disabled={running}
                      onClick={() => guard() && window.badges.liveIdleStart({ count: iCount })}
                    >
                      <Play className="size-4" /> {t('bg.liveStart')}
                    </button>
                  </div>
                )}
                <p className="text-[10.5px] text-faint">{t('bg.liveNote')}</p>
              </Card>

              {/* console */}
              <ConsoleBox
                title={t('bg.console')}
                scrollRef={logRef}
                actions={
                  <button className="btn-ghost !px-2 !py-1 text-[11px]" onClick={() => window.badges.clear().then(setS)}>
                    <Trash2 className="size-3.5" /> {t('bg.clear')}
                  </button>
                }
              >
                {(s?.logs ?? []).map((l, i) => (
                  <div
                    key={i}
                    className={cx(
                      l.level === 'error'
                        ? 'text-danger'
                        : l.level === 'warn'
                          ? 'text-warn'
                          : l.level === 'ok' || l.level === 'sent'
                            ? 'text-ok'
                            : 'text-muted'
                    )}
                  >
                    {l.target ? `[${l.target}] ` : ''}
                    {l.msg}
                  </div>
                ))}
              </ConsoleBox>
            </>
          ) : (
            <Card>
              <EmptyState icon={<Award className="size-8" />} text={t('bg.noProfile')} />
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
