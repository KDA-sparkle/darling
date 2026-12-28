import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  UserRound,
  LogIn,
  LogOut,
  ShieldCheck,
  Users,
  Activity,
  Clock,
  CalendarDays,
  Crown,
  Plus,
  X,
  Ban,
  RefreshCw
} from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, PageHeader, SectionTitle, Toggle } from '../components/ui'
import {
  avatarUrl,
  bannerUrl,
  defaultAvatarUrl,
  emptyIdentity,
  type IdState,
  type Identity,
  type AdminStats,
  type AdminUser,
  type LeaderRow,
  type LeaderCategory,
  type Banlist,
  type BanKind,
  type ProfileReview,
  emptyBanlist,
  BAN_KINDS,
  BIO_MAX,
  LEADER_CATEGORIES
} from '@shared/identity'
import { appNotify } from '../lib/appNotify'

// -------------------------------------------------------------------------
const BADGE_META: Record<string, { emoji: string; fr: string; en: string }> = {
  owner: { emoji: '👑', fr: 'Administrateur', en: 'Administrator' },
  founder: { emoji: '✦', fr: 'Fondateur', en: 'Founder' },
  beta: { emoji: '⚡', fr: 'Bêta-testeur', en: 'Beta tester' },
  vip: { emoji: '★', fr: 'VIP', en: 'VIP' },
  early: { emoji: '🌙', fr: 'Première heure', en: 'Early supporter' }
}

function badgeLabel(slug: string, fr: boolean): string {
  const m = BADGE_META[slug]
  return m ? `${m.emoji} ${fr ? m.fr : m.en}` : slug
}

function fmtDuration(ms: number, fr: boolean): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const d = Math.floor(h / 24)
  const rh = h % 24
  if (d > 0) return fr ? `${d} j ${rh} h` : `${d}d ${rh}h`
  if (h > 0) return `${h} h ${m} min`
  if (m > 0) return `${m} min`
  return `${s} s`
}

function fmtDate(ms: number, lang: string): string {
  try {
    return new Date(ms).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-US', {
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    })
  } catch {
    return '-'
  }
}
// -------------------------------------------------------------------------

function Chip({ children, onRemove }: { children: ReactNode; onRemove?: () => void }): ReactNode {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-accent/30 bg-accent/10 px-2.5 py-1 text-[11.5px] font-semibold text-accent">
      {children}
      {onRemove && (
        <button onClick={onRemove} className="grid size-3.5 place-items-center rounded-full hover:bg-accent/20" title="x">
          <X className="size-3" />
        </button>
      )}
    </span>
  )
}

function bioError(code: string | undefined, t: (k: string) => string): string {
  switch (code) {
    case 'too_long':
      return t('account.bio.err.tooLong')
    case 'no_links':
      return t('account.bio.err.noLinks')
    case 'blocked':
      return t('account.bio.err.blocked')
    case 'banned':
      return t('account.bio.err.banned')
    default:
      return t('account.bio.err.generic')
  }
}

function BioEditor({ bio }: { bio: string | null }): ReactNode {
  const { t } = useApp()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(bio ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const open = (): void => {
    setDraft(bio ?? '')
    setError(null)
    setEditing(true)
  }
  const save = async (): Promise<void> => {
    setSaving(true)
    setError(null)
    const r = await window.identity.setProfile(draft.trim())
    setSaving(false)
    if (r.ok) setEditing(false)
    else setError(bioError(r.error, t))
  }

  if (!editing) {
    return (
      <div className="mt-3 rounded-xl border border-line/[0.07] bg-raised/40 p-3">
        <div className="flex items-start justify-between gap-2">
          <p className={cx('text-[12.5px]', bio ? 'text-ink' : 'text-faint italic')}>
            {bio || t('account.bio.empty')}
          </p>
          <button
            onClick={open}
            className="shrink-0 rounded-lg border border-line/15 px-2 py-1 text-[11.5px] text-faint transition hover:text-ink"
          >
            {t('account.bio.edit')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="mt-3 rounded-xl border border-line/[0.07] bg-raised/40 p-3">
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value.slice(0, BIO_MAX))}
        maxLength={BIO_MAX}
        rows={3}
        placeholder={t('account.bio.ph')}
        className="w-full resize-none rounded-lg border border-line/15 bg-surface px-3 py-2 text-[12.5px] text-ink outline-none focus:border-accent/40"
      />
      <div className="mt-2 flex items-center justify-between">
        <span className="text-[11px] text-faint">
          {draft.length}/{BIO_MAX}
        </span>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setEditing(false)}
            className="rounded-lg px-2.5 py-1.5 text-[12px] text-faint transition hover:text-ink"
          >
            {t('account.bio.cancel')}
          </button>
          <button
            onClick={() => void save()}
            disabled={saving}
            className={cx(
              'rounded-lg bg-accent/15 px-3 py-1.5 text-[12px] font-semibold text-accent transition',
              saving ? 'opacity-70' : 'hover:bg-accent/25'
            )}
          >
            {t('account.bio.save')}
          </button>
        </div>
      </div>
      {error && <p className="mt-1.5 text-[11.5px] text-red-300">{error}</p>}
    </div>
  )
}

function ProfileCard({ id, onLogin, onLogout, pairing, offline }: { id: Identity; onLogin: () => void; onLogout: () => void; pairing: boolean; offline: boolean }): ReactNode {
  const { t, settings } = useApp()
  const fr = settings.lang === 'fr'

  if (!id.linked || !id.discordId) {
    return (
      <Card className="space-y-4">
        <div className="flex flex-col items-center gap-3 py-6 text-center">
          <span className="grid size-16 place-items-center rounded-full bg-raised/60 text-faint">
            <UserRound className="size-8" />
          </span>
          <div>
            <p className="text-[15px] font-semibold text-ink">{t(offline ? 'account.offline.title' : 'account.notLinked')}</p>
            <p className="mx-auto mt-1 max-w-sm text-[12.5px] text-faint">{t(offline ? 'account.offline.hint' : 'account.notLinked.hint')}</p>
          </div>
          <button
            onClick={onLogin}
            disabled={pairing}
            className={cx(
              'mt-1 inline-flex items-center gap-2 rounded-xl bg-[#5865F2] px-4 py-2.5 text-[13px] font-semibold text-white transition',
              pairing ? 'opacity-70' : 'hover:brightness-110'
            )}
          >
            <LogIn className="size-4" />
            {pairing ? t('account.pairing') : t('account.login')}
          </button>
          {pairing && <p className="text-[11.5px] text-faint">{t('account.pairing.hint')}</p>}
        </div>
      </Card>
    )
  }

  const banner = bannerUrl(id.discordId, id.banner, 600)
  const avatar = avatarUrl(id.discordId, id.avatar, 128) ?? defaultAvatarUrl(id.discordId)
  const name = id.globalName || id.username || 'Discord'
  const badges = [...(id.owner ? ['owner'] : []), ...id.badges.filter((b) => b !== 'owner')]

  return (
    <div className="panel overflow-hidden">
      <div className="relative z-0 h-28 w-full bg-gradient-to-br from-accent/30 via-accent/10 to-transparent">
        {banner && <img src={banner} alt="" className="absolute inset-0 h-full w-full object-cover" />}
      </div>
      <div className="relative z-10 px-5 pb-5">
        <div className="-mt-9 flex items-end justify-between gap-3">
          <img
            src={avatar}
            alt={name}
            className="size-[72px] rounded-2xl border-4 border-surface bg-surface object-cover shadow-lg"
          />
          <button
            onClick={onLogout}
            className="mb-1 inline-flex items-center gap-1.5 rounded-lg border border-line/15 px-2.5 py-1.5 text-[12px] font-medium text-faint transition hover:border-danger/40 hover:text-danger"
          >
            <LogOut className="size-3.5" />
            {t('account.logout')}
          </button>
        </div>
        <p className="mt-1 text-right text-[11px] text-faint">{t('account.logout.note')}</p>

        <div className="mt-3">
          <div className="flex items-center gap-2">
            <h2 className="text-[18px] font-bold text-ink">{name}</h2>
            {id.owner && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 px-2 py-0.5 text-[11px] font-semibold text-amber-400">
                <Crown className="size-3" />
                {t('account.owner')}
              </span>
            )}
          </div>
          {id.username && <p className="text-[12.5px] text-faint">@{id.username}</p>}
        </div>

        {badges.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {badges.map((b) => (
              <Chip key={b}>{badgeLabel(b, fr)}</Chip>
            ))}
          </div>
        )}

        <BioEditor bio={id.bio} />

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-line/[0.07] bg-raised/40 p-3">
            <div className="flex items-center gap-1.5 text-faint">
              <CalendarDays className="size-3.5" />
              <span className="text-[10.5px] font-semibold uppercase tracking-wide">{t('account.since')}</span>
            </div>
            <p className="mt-1 text-[13.5px] font-semibold text-ink">{id.since ? fmtDate(id.since, settings.lang) : '-'}</p>
          </div>
          <div className="rounded-xl border border-line/[0.07] bg-raised/40 p-3">
            <div className="flex items-center gap-1.5 text-faint">
              <Clock className="size-3.5" />
              <span className="text-[10.5px] font-semibold uppercase tracking-wide">{t('account.total')}</span>
            </div>
            <p className="mt-1 text-[13.5px] font-semibold text-ink">{fmtDuration(id.totalMs, fr)}</p>
          </div>
        </div>
      </div>
    </div>
  )
}

function leaderMetric(cat: LeaderCategory, r: LeaderRow, fr: boolean): string {
  switch (cat) {
    case 'bots':
      return `🤖 ${r.botCount}`
    case 'selfbots':
      return `🧩 ${r.sbCount}`
    case 'quests':
      return `🎯 ${r.questCount}`
    case 'oldest':
      return r.since ? new Date(r.since).toLocaleDateString(fr ? 'fr-FR' : 'en-US') : '-'
    default:
      return fmtDuration(r.totalMs, fr)
  }
}

function LeaderboardCard({ selfAnon }: { selfAnon: string | null }): ReactNode {
  const { t, settings } = useApp()
  const fr = settings.lang === 'fr'
  const [cat, setCat] = useState<LeaderCategory>('time')
  const [rows, setRows] = useState<LeaderRow[] | null>(null)

  useEffect(() => {
    let alive = true
    setRows(null)
    try {
      void window.identity?.leaderboard(cat).then((r) => {
        if (alive) setRows(r)
      })
    } catch {
      /* ignore */
    }
    return () => {
      alive = false
    }
  }, [cat])

  return (
    <Card className="space-y-3">
      <SectionTitle title={t('account.rank')} hint={t('account.rank.hint')} />
      <div className="flex flex-wrap gap-1.5">
        {LEADER_CATEGORIES.map((c) => (
          <button
            key={c}
            onClick={() => setCat(c)}
            className={cx(
              'rounded-lg px-2.5 py-1 text-[12px] font-medium transition',
              cat === c ? 'bg-accent/15 text-accent' : 'text-faint hover:bg-white/[0.04] hover:text-ink'
            )}
          >
            {t(`account.rank.cat.${c}`)}
          </button>
        ))}
      </div>
      {rows === null && <p className="text-[12px] text-faint">…</p>}
      {rows && rows.length === 0 && <p className="text-[12px] text-faint">{t('account.rank.empty')}</p>}
      <div className="space-y-1.5">
        {rows?.map((r, i) => {
          const me = selfAnon !== null && r.anonName === selfAnon
          return (
            <div
              key={`${r.anonName}-${i}`}
              className={cx(
                'flex items-center gap-3 rounded-xl border p-2.5',
                me ? 'border-accent/40 bg-accent/10' : 'border-line/[0.07] bg-raised/40'
              )}
            >
              <span
                className={cx(
                  'grid size-7 shrink-0 place-items-center rounded-lg text-[12px] font-bold tabular-nums',
                  i === 0 ? 'bg-amber-400/20 text-amber-400' : i === 1 ? 'bg-slate-300/20 text-slate-300' : i === 2 ? 'bg-orange-400/20 text-orange-400' : 'bg-raised/70 text-faint'
                )}
              >
                {i + 1}
              </span>
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">
                {r.anonName}
                {me && <span className="ml-1.5 text-[11px] font-normal text-accent">({t('account.rank.you')})</span>}
              </span>
              <span className="shrink-0 text-[12px] font-semibold tabular-nums text-ink">{leaderMetric(cat, r, fr)}</span>
            </div>
          )
        })}
      </div>
    </Card>
  )
}

function AdminPanel(): ReactNode {
  const { t, settings } = useApp()
  const fr = settings.lang === 'fr'
  const [stats, setStats] = useState<AdminStats | null>(null)
  const [statLoading, setStatLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [users, setUsers] = useState<AdminUser[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [bans, setBans] = useState<Banlist>(emptyBanlist())
  const [banKind, setBanKind] = useState<BanKind>('discord')
  const [banValue, setBanValue] = useState('')
  const [banReason, setBanReason] = useState('')
  const [profiles, setProfiles] = useState<ProfileReview[] | null>(null)

  const loadStats = useCallback(async () => {
    setStatLoading(true)
    try {
      setStats(await window.identity.adminStats())
    } catch {
      /* ignore */
    }
    setStatLoading(false)
  }, [])

  const runSearch = useCallback(async (q: string) => {
    setSearching(true)
    try {
      setUsers(await window.identity.adminSearch(q))
    } catch {
      setUsers([])
    }
    setSearching(false)
  }, [])

  const loadBans = useCallback(async () => {
    try {
      setBans(await window.identity.adminBanlist())
    } catch {
      /* ignore */
    }
  }, [])

  const loadProfiles = useCallback(async () => {
    try {
      setProfiles(await window.identity.adminProfiles())
    } catch {
      setProfiles([])
    }
  }, [])

  useEffect(() => {
    void loadStats()
    void loadBans()
    void loadProfiles()
  }, [loadStats, loadBans, loadProfiles])

  const refreshUsers = (): void => {
    if (users !== null) void runSearch(query)
  }

  // The admin IPC calls resolve with ok:false instead of throwing: say so.
  const failed = (error?: string): void => {
    appNotify({ level: 'error', title: fr ? 'Action admin échouée' : 'Admin action failed', message: error, ttl: 8000 })
  }

  const banUser = async (discordId: string): Promise<void> => {
    const r = await window.identity.adminBan('discord', discordId)
    if (r.ok) void loadBans()
    else failed(r.error)
  }
  const doBan = async (): Promise<void> => {
    const v = banValue.trim()
    if (!v) return
    const r = await window.identity.adminBan(banKind, v, banReason.trim() || undefined)
    if (r.ok) {
      setBanValue('')
      setBanReason('')
      void loadBans()
    } else failed(r.error)
  }
  const doUnban = async (kind: BanKind, value: string): Promise<void> => {
    const r = await window.identity.adminUnban(kind, value)
    if (r.ok) void loadBans()
    else failed(r.error)
  }

  const addBadge = async (discordId: string): Promise<void> => {
    const badge = (drafts[discordId] || '').trim().toLowerCase()
    if (!badge) return
    const r = await window.identity.adminBadge(discordId, badge, 'add')
    if (r.ok) {
      setDrafts((d) => ({ ...d, [discordId]: '' }))
      refreshUsers()
    } else failed()
  }
  const removeBadge = async (discordId: string, badge: string): Promise<void> => {
    const r = await window.identity.adminBadge(discordId, badge, 'remove')
    if (r.ok) refreshUsers()
    else failed()
  }

  const versionRows = stats ? Object.entries(stats.versions).sort((a, b) => b[1] - a[1]) : []
  const banRows = BAN_KINDS.flatMap((k) =>
    Object.entries(bans[k]).map(([value, info]) => ({ kind: k, value, reason: info.reason }))
  )

  return (
    <Card className="space-y-4">
      <div className="flex items-center justify-between">
        <SectionTitle title={t('account.admin')} hint={t('account.admin.hint')} />
        <button
          onClick={() => void loadStats()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line/15 px-2.5 py-1.5 text-[12px] text-faint transition hover:text-ink"
        >
          <RefreshCw className={cx('size-3.5', statLoading && 'animate-spin')} />
          {t('account.refresh')}
        </button>
      </div>

      {/* Stats tiles */}
      <div className="grid grid-cols-3 gap-3">
        <StatTile icon={Users} label={t('account.stat.installs')} value={stats ? String(stats.installs) : '…'} />
        <StatTile icon={Activity} label={t('account.stat.online')} value={stats ? String(stats.online) : '…'} tone="accent" />
        <StatTile icon={ShieldCheck} label={t('account.stat.linked')} value={stats ? String(stats.linkedUsers) : '…'} />
      </div>

      {versionRows.length > 0 && (
        <div className="rounded-xl border border-line/[0.07] bg-raised/40 p-3">
          <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-wide text-faint">{t('account.versions')}</p>
          <div className="flex flex-wrap gap-1.5">
            {versionRows.map(([v, n]) => (
              <span key={v} className="rounded-md bg-raised/70 px-2 py-1 text-[11.5px] text-ink">
                v{v} <span className="text-faint">· {n}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Users: search on demand, never load the whole base */}
      <div>
        <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-wide text-faint">{t('account.users')}</p>
        <div className="mb-2 flex items-center gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void runSearch(query)}
            placeholder={t('account.searchPh')}
            className="flex-1 rounded-lg border border-line/15 bg-surface px-3 py-2 text-[12.5px] text-ink outline-none focus:border-accent/40"
          />
          <button
            onClick={() => void runSearch(query)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent/15 px-3 py-2 text-[12.5px] font-semibold text-accent transition hover:bg-accent/25"
          >
            <RefreshCw className={cx('size-3.5', searching && 'animate-spin')} />
            {t('account.search')}
          </button>
        </div>
        <div className="space-y-2">
          {users === null && <p className="text-[12px] text-faint">{t('account.searchHint')}</p>}
          {users !== null && users.length === 0 && <p className="text-[12px] text-faint">{searching ? '…' : t('account.noUsers')}</p>}
          {(users ?? []).map((u) => {
            const avatar = avatarUrl(u.id, u.avatar, 64) ?? defaultAvatarUrl(u.id)
            const name = u.globalName || u.username || u.id
            return (
              <div key={u.id} className="rounded-xl border border-line/[0.07] bg-raised/40 p-3">
                <div className="flex items-center gap-3">
                  <img src={avatar} alt="" className="size-9 rounded-lg object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-ink">{name}</p>
                    <p className="truncate text-[11px] text-faint">
                      {u.id}
                      {u.usageMs ? ` · ${fmtDuration(u.usageMs, fr)}` : ''}
                    </p>
                  </div>
                  <button
                    onClick={() => void banUser(u.id)}
                    className="grid size-7 place-items-center rounded-lg bg-red-500/15 text-red-300 transition hover:bg-red-500/25"
                    title={t('account.ban.user')}
                  >
                    <Ban className="size-3.5" />
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {u.badges.map((b) => (
                    <Chip key={b} onRemove={() => void removeBadge(u.id, b)}>
                      {badgeLabel(b, fr)}
                    </Chip>
                  ))}
                  <div className="flex items-center gap-1">
                    <input
                      value={drafts[u.id] || ''}
                      onChange={(e) => setDrafts((d) => ({ ...d, [u.id]: e.target.value }))}
                      onKeyDown={(e) => e.key === 'Enter' && void addBadge(u.id)}
                      placeholder={t('account.badgePh')}
                      className="w-28 rounded-lg border border-line/15 bg-surface px-2 py-1 text-[11.5px] text-ink outline-none focus:border-accent/40"
                    />
                    <button
                      onClick={() => void addBadge(u.id)}
                      className="grid size-7 place-items-center rounded-lg bg-accent/15 text-accent transition hover:bg-accent/25"
                      title={t('account.addBadge')}
                    >
                      <Plus className="size-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* Bans: bannir par type + valeur, et lever un ban existant */}
      <div>
        <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-wide text-faint">{t('account.ban.title')}</p>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <select
            value={banKind}
            onChange={(e) => setBanKind(e.target.value as BanKind)}
            className="rounded-lg border border-line/15 bg-surface px-2 py-2 text-[12.5px] text-ink outline-none focus:border-accent/40"
          >
            {BAN_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`account.ban.kind.${k}`)}
              </option>
            ))}
          </select>
          <input
            value={banValue}
            onChange={(e) => setBanValue(e.target.value)}
            placeholder={t('account.ban.valuePh')}
            className="min-w-[8rem] flex-1 rounded-lg border border-line/15 bg-surface px-3 py-2 text-[12.5px] text-ink outline-none focus:border-accent/40"
          />
          <input
            value={banReason}
            onChange={(e) => setBanReason(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void doBan()}
            placeholder={t('account.ban.reasonPh')}
            className="min-w-[8rem] flex-1 rounded-lg border border-line/15 bg-surface px-3 py-2 text-[12.5px] text-ink outline-none focus:border-accent/40"
          />
          <button
            onClick={() => void doBan()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-500/15 px-3 py-2 text-[12.5px] font-semibold text-red-300 transition hover:bg-red-500/25"
          >
            <Ban className="size-3.5" />
            {t('account.ban.do')}
          </button>
        </div>
        <div className="space-y-1.5">
          {banRows.length === 0 && <p className="text-[12px] text-faint">{t('account.ban.empty')}</p>}
          {banRows.map((b) => (
            <div key={`${b.kind}:${b.value}`} className="flex items-center gap-2 rounded-lg border border-line/[0.07] bg-raised/40 px-2.5 py-1.5">
              <span className="rounded-md bg-red-500/15 px-1.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-red-300">
                {t(`account.ban.kind.${b.kind}`)}
              </span>
              <span className="min-w-0 flex-1 truncate text-[12px] text-ink">
                {b.value}
                {b.reason ? <span className="text-faint"> · {b.reason}</span> : null}
              </span>
              <button
                onClick={() => void doUnban(b.kind, b.value)}
                className="grid size-6 place-items-center rounded-md text-faint transition hover:bg-raised hover:text-ink"
                title={t('account.ban.lift')}
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Modération : bios récentes à relire, avec l'historique et un ban rapide */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <p className="text-[10.5px] font-semibold uppercase tracking-wide text-faint">{t('account.profiles.title')}</p>
          <button
            onClick={() => void loadProfiles()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line/15 px-2 py-1 text-[11.5px] text-faint transition hover:text-ink"
          >
            <RefreshCw className="size-3" />
            {t('account.refresh')}
          </button>
        </div>
        <div className="space-y-2">
          {(profiles === null || profiles.length === 0) && (
            <p className="text-[12px] text-faint">{t('account.profiles.empty')}</p>
          )}
          {(profiles ?? []).map((p) => {
            const avatar = avatarUrl(p.id, p.avatar, 64) ?? defaultAvatarUrl(p.id)
            const name = p.globalName || p.username || p.id
            return (
              <div key={p.id} className="rounded-xl border border-line/[0.07] bg-raised/40 p-3">
                <div className="flex items-center gap-3">
                  <img src={avatar} alt="" className="size-8 rounded-lg object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12.5px] font-semibold text-ink">{name}</p>
                    <p className="truncate text-[10.5px] text-faint">{p.id}</p>
                  </div>
                  <button
                    onClick={async () => {
                      await banUser(p.id)
                      void loadProfiles()
                    }}
                    className="grid size-7 place-items-center rounded-lg bg-red-500/15 text-red-300 transition hover:bg-red-500/25"
                    title={t('account.ban.user')}
                  >
                    <Ban className="size-3.5" />
                  </button>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-[12.5px] text-ink">{p.bio}</p>
                {p.bioLog.length > 0 && (
                  <div className="mt-1.5 border-t border-line/[0.07] pt-1.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-faint">{t('account.profiles.history')}</p>
                    {p.bioLog.map((h, i) => (
                      <p key={i} className="mt-0.5 truncate text-[11px] text-faint">{h.bio}</p>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </Card>
  )
}

function StatTile({
  icon: Icon,
  label,
  value,
  tone
}: {
  icon: typeof Users
  label: string
  value: string
  tone?: 'accent'
}): ReactNode {
  return (
    <div className="rounded-xl border border-line/[0.07] bg-raised/40 p-3">
      <div className="flex items-center gap-1.5 text-faint">
        <Icon className="size-3.5" />
        <span className="text-[10.5px] font-semibold uppercase tracking-wide">{label}</span>
      </div>
      <p className={cx('mt-1 text-[20px] font-bold tabular-nums', tone === 'accent' ? 'text-accent' : 'text-ink')}>{value}</p>
    </div>
  )
}

export function AccountPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<IdState>({
    enabled: true,
    installId: null,
    identity: emptyIdentity(),
    pairing: false,
    error: null,
    offline: false,
    banned: false,
    banReason: null,
    logoutPending: false,
    ownerKnown: false
  })

  useEffect(() => {
    let alive = true
    try {
      void window.identity?.getState().then((s) => {
        if (alive) setState(s)
      })
    } catch {
      /* preload not ready */
    }
    const off = window.identity?.onEvent((s) => setState(s))
    return () => {
      alive = false
      off?.()
    }
  }, [])

  const login = (): void => {
    void window.identity?.login()
  }
  const logout = (): void => {
    void window.identity?.logout()
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader icon={<UserRound className="size-6" />} title={t('account.title')} subtitle={t('account.subtitle')} />

      {state.banned && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3">
          <p className="text-[14px] font-semibold text-red-300">{t('account.banned.title')}</p>
          <p className="mt-1 text-[12.5px] text-red-200/80">{t('account.banned.body')}</p>
          {state.banReason && (
            <p className="mt-1 text-[12px] text-red-200/60">{t('account.banned.reason')} {state.banReason}</p>
          )}
        </div>
      )}

      {state.logoutPending && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
          <p className="min-w-0 flex-1 text-[12.5px] text-ink">{t(state.error === 'settings' ? 'account.logout.blocked' : 'account.logout.pending')}</p>
          <button className="btn-quiet" onClick={logout}>
            {t('account.logout.retry')}
          </button>
        </div>
      )}

      {state.error === 'unreachable' && (
        <p role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-[12.5px] text-ink">
          {t('account.login.unreachable')}
        </p>
      )}

      {state.offline && state.identity.linked && (
        <p role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-[12.5px] text-ink">
          {t('account.offline.last')}
        </p>
      )}

      <ProfileCard id={state.identity} onLogin={login} onLogout={logout} pairing={state.pairing} offline={state.offline && !state.logoutPending && !state.banned} />

      {/* Presence / telemetry switch */}
      <Card className="space-y-2">
        <SectionTitle title={t('account.presence')} hint={t('account.presence.hint')} />
        <Toggle
          on={state.enabled}
          onChange={(v) => void window.identity?.setEnabled(v)}
          label={t('account.presence.toggle')}
        />
        <p className="text-[11.5px] text-faint">{t('account.presence.note')}</p>
        <p className="mt-1 text-[11px] text-faint/80">{t('account.device.note')}</p>
      </Card>

      <LeaderboardCard selfAnon={state.identity.anonName} />

      {state.identity.owner && <AdminPanel />}
    </div>
  )
}
