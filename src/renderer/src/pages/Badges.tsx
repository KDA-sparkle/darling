import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Award, Cookie, Fingerprint, Gamepad2, Play, RefreshCw, Radio, Square, Trash2, Upload } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, ConsoleBox, EmptyState, PageHeader, SectionTitle } from '../components/ui'
import { TokenPicker, TokenWarning } from '../components/TokenPicker'
import type { BgImport, BgOrb, BgProfile, BgState } from '@shared/badges'

// Discord's default avatar for accounts without one (keeps the mirror from
// showing a broken image).
const DEFAULT_AVATAR = 'https://cdn.discordapp.com/embed/avatars/0.png'

function Orb({ orb }: { orb: BgOrb }): ReactNode {
  const { t } = useApp()
  const val = orb.value ?? 0
  const pct =
    orb.nextThreshold && orb.nextThreshold > 0 ? Math.min(100, Math.round((val / orb.nextThreshold) * 100)) : val > 0 ? 100 : 0
  return (
    <div className="panel p-3">
      <div className="flex items-baseline justify-between">
        <span className="text-[12px] font-semibold text-ink">{orb.label}</span>
        <span className="grad-text text-[15px] font-bold">
          {orb.value != null ? Math.round(orb.value) : '—'}
          <span className="ml-0.5 text-[10px] font-normal text-faint">{orb.unit}</span>
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-raised">
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${pct}%`, background: 'linear-gradient(90deg, rgb(var(--accent)), rgb(var(--accent-2)))' }}
        />
      </div>
      <div className="mt-1.5 flex items-center justify-between text-[10.5px]">
        <span className="text-accent">{orb.tierName ?? (orb.tier ? t('bg.tier', { n: orb.tier }) : '—')}</span>
        {orb.nextName && orb.nextThreshold != null && (
          <span className="text-faint">{t('bg.next', { name: orb.nextName, v: orb.nextThreshold, u: orb.unit })}</span>
        )}
      </div>
    </div>
  )
}

function ProfileMirror({ profile }: { profile: BgProfile }): ReactNode {
  const name = profile.globalName || profile.username || '—'
  return (
    <Card className="overflow-hidden !p-0">
      <div
        className="h-20 w-full bg-raised"
        style={
          profile.banner
            ? { backgroundImage: `url(${profile.banner})`, backgroundSize: 'cover', backgroundPosition: 'center' }
            : { background: 'linear-gradient(120deg, rgb(var(--accent) / 0.5), rgb(var(--accent-2) / 0.4))' }
        }
      />
      <div className="px-4 pb-4">
        <div className="-mt-7 flex items-end gap-3">
          <img
            src={profile.avatar ?? DEFAULT_AVATAR}
            alt=""
            onError={(e) => {
              if (e.currentTarget.src !== DEFAULT_AVATAR) e.currentTarget.src = DEFAULT_AVATAR
            }}
            className="size-14 rounded-2xl border-2 border-surface bg-raised object-cover"
          />
          <div className="min-w-0 flex-1 pb-1">
            <div className="truncate text-[15px] font-bold text-ink">{name}</div>
            {profile.username && name !== profile.username && (
              <div className="truncate text-[11px] text-faint">@{profile.username}</div>
            )}
          </div>
        </div>
        {profile.pronouns && <div className="mt-2 text-[11px] text-muted">{profile.pronouns}</div>}
        {profile.bio && <p className="mt-1 whitespace-pre-wrap text-[12px] leading-relaxed text-muted">{profile.bio}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {profile.nitro && <span className="chip border-accent/30 bg-accent/10 text-accent">{profile.nitro}</span>}
          {profile.flags.map((f) => (
            <span key={f.label} className="chip border-line/15 text-muted" title={f.label}>
              {f.glyph} {f.label}
            </span>
          ))}
        </div>
        {profile.createdAt && <div className="mt-2 text-[10.5px] text-faint">Discord · {profile.createdAt}</div>}
      </div>
    </Card>
  )
}

export function Badges(): ReactNode {
  const { t } = useApp()
  const [s, setS] = useState<BgState | null>(null)
  const [busy, setBusy] = useState(false)
  const [cookie, setCookie] = useState('')
  const [fpBusy, setFpBusy] = useState(false)
  const [gCount, setGCount] = useState(20)
  const [gHours, setGHours] = useState(40)
  const [pCount, setPCount] = useState(50)
  const [sHours, setSHours] = useState(20)
  const [live, setLive] = useState(false)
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
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-3">
                  <SectionTitle title={t('bg.profile')} />
                  {profile ? (
                    <ProfileMirror profile={profile} />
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
