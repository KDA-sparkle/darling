import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { Eye, EyeOff, KeyRound, Plus, Pencil, Trash2, ShieldAlert, FolderOpen, Copy, RefreshCw, FileText, Cookie, HelpCircle, Check, Sparkles, Download, CheckCircle2, AlertTriangle, Rocket, LogIn, Loader2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, Row, SectionTitle, Segmented, Toggle } from '../components/ui'
import { ACCENTS, LANGS, THEMES, type Accent } from '@shared/settings'
import type { UpState, UpStatus } from '@shared/updater'
import { openWhatsNew } from '../components/WhatsNew'
import { openRoadmap } from '../components/ComingSoon'
import { useOwner } from "../lib/festive";
import { DECORS, festiveChoice, type FestiveChoice } from "@shared/festive";

function AccentPicker(): ReactNode {
  const { settings, updateSettings } = useApp()
  return (
    <div className="flex gap-2">
      {ACCENTS.map((a: Accent) => (
        <button
          key={a}
          onClick={() => updateSettings({ accent: a })}
          aria-label={a}
          data-accent={a}
          className={cx(
            'size-7 rounded-full border-2 transition',
            settings.accent === a ? 'border-ink scale-110' : 'border-transparent hover:scale-105'
          )}
          style={{ background: 'linear-gradient(135deg, rgb(var(--accent)), rgb(var(--accent-2)))' }}
        />
      ))}
    </div>
  )
}

function CookieGuide(): ReactNode {
  const { t } = useApp()
  const steps = ['s1', 's2', 's3', 's4', 's5'] as const
  return (
    <div className="rounded-xl border border-accent/20 bg-accent/5 p-3.5">
      <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-ink">
        <HelpCircle className="size-4 text-accent" /> {t('set.cookieGuide.title')}
      </div>
      <p className="mb-3 text-[11.5px] leading-relaxed text-muted">{t('set.cookieGuide.intro')}</p>
      <ol className="space-y-2">
        {steps.map((s, i) => (
          <li key={s} className="flex gap-2.5 text-[12px] leading-relaxed text-ink">
            <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent/15 text-[11px] font-semibold text-accent">
              {i + 1}
            </span>
            <span>{t(`set.cookieGuide.${s}`)}</span>
          </li>
        ))}
      </ol>
      <p className="mt-3 rounded-lg border border-line/10 bg-base/40 p-2.5 text-[11px] leading-relaxed text-faint">
        {t('set.cookieGuide.note')}
      </p>
    </div>
  )
}

function CookieEditor({ id, onSaved }: { id: string; onSaved: () => void }): ReactNode {
  const { t } = useApp()
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let alive = true
    window.api.vault.revealCookie(id).then((c) => {
      if (alive) {
        setValue(c ?? '')
        setLoaded(true)
      }
    })
    return () => {
      alive = false
    }
  }, [id])

  const save = async (): Promise<void> => {
    setBusy(true)
    try {
      await window.api.vault.setCookie(id, value.trim())
      onSaved()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-2 space-y-2 rounded-lg border border-line/10 bg-base/40 p-2.5">
      <input
        className="input font-mono text-[11px]"
        placeholder={loaded ? 'cf_clearance=…' : '…'}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <button className="btn-quiet w-full !py-1.5 text-[12px]" disabled={busy} onClick={save}>
        <Check className="size-3.5" /> {t('set.vault.cookieSave')}
      </button>
    </div>
  )
}

function TokenEditor({ id, onSaved }: { id: string; onSaved: () => void }): ReactNode {
  const { t } = useApp()
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)

  const save = async (): Promise<void> => {
    if (!value.trim()) return
    setBusy(true)
    setRefused(null)
    try {
      await window.api.vault.setToken(id, value.trim())
      onSaved()
    } catch (e) {
      const { message } = e as Error
      if (message.includes('account-mismatch')) setRefused('tok.err.otherAccount')
      else if (message.includes('invalid-token')) setRefused('tok.err.tokenRefused')
      else throw e
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-2 space-y-2 rounded-lg border border-line/10 bg-base/40 p-2.5">
      <input
        className="input font-mono text-[11px]"
        type="password"
        placeholder={t('set.vault.tokenNew')}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        autoFocus
      />
      {refused && <p className="text-[12px] text-danger">{t(refused)}</p>}
      <button className="btn-quiet w-full !py-1.5 text-[12px]" disabled={busy || !value.trim()} onClick={save}>
        <Check className="size-3.5" /> {t('set.vault.tokenSave')}
      </button>
    </div>
  )
}

function Vault(): ReactNode {
  const { t, info, vault, refreshVault, settings } = useApp()
  const [adding, setAdding] = useState(false)
  const [label, setLabel] = useState('')
  const [token, setToken] = useState('')
  const [username, setUsername] = useState('')
  const [cookie, setCookie] = useState('')
  const [busy, setBusy] = useState(false)
  const [logging, setLogging] = useState(false)
  const [reconnecting, setReconnecting] = useState<string | null>(null)
  const [revealed, setRevealed] = useState<Record<string, string>>({})
  const [editingToken, setEditingToken] = useState<string | null>(null)
  const [editingCookie, setEditingCookie] = useState<string | null>(null)
  const [showGuide, setShowGuide] = useState(false)

  const save = async (): Promise<void> => {
    if (!token.trim()) return
    setBusy(true)
    try {
      await window.api.vault.add(label, token, username.trim() || null, cookie.trim() || null)
      setLabel('')
      setToken('')
      setUsername('')
      setCookie('')
      setAdding(false)
      await refreshVault()
    } finally {
      setBusy(false)
    }
  }

  // Add an account straight from the vault via the Discord login window: no
  // token to paste, and it creates the persistent session that lets the token
  // be refreshed silently later.
  const addViaLogin = async (): Promise<void> => {
    setLogging(true)
    try {
      const r = await window.api.token.loginCapture()
      if (r.ok) {
        const u = r.user
        await window.api.vault.add(
          u.origin || u.username || 'Discord',
          u.token,
          u.username,
          u.cookie ?? null,
          u.partition ?? null
        )
        await refreshVault()
      }
    } finally {
      setLogging(false)
    }
  }

  // Silent reconnect from an account's persistent session (no password).
  const reconnect = async (id: string): Promise<void> => {
    setReconnecting(id)
    try {
      await window.api.vault.refresh(id)
      await refreshVault()
    } finally {
      setReconnecting(null)
    }
  }

  const toggleReveal = async (id: string): Promise<void> => {
    if (revealed[id]) {
      setRevealed((r) => {
        const next = { ...r }
        delete next[id]
        return next
      })
      return
    }
    const value = await window.api.vault.reveal(id)
    if (value) setRevealed((r) => ({ ...r, [id]: value }))
  }

  // Human "4 min ago" in the active language, for the last successful login.
  const relTime = (ms?: number): string | null => {
    if (!ms) return null
    const diff = ms - Date.now()
    const abs = Math.abs(diff)
    const rtf = new Intl.RelativeTimeFormat(settings.lang === 'en' ? 'en' : 'fr', { numeric: 'auto' })
    if (abs < 3_600_000) return rtf.format(Math.round(diff / 60_000), 'minute')
    if (abs < 86_400_000) return rtf.format(Math.round(diff / 3_600_000), 'hour')
    return rtf.format(Math.round(diff / 86_400_000), 'day')
  }

  // Per-account health, read only from the vault metadata (no live hub call):
  // corrupt entry, token Discord has revoked, a confirmed-good token, or one
  // that has never been confirmed yet.
  type VaultState = { label: string; tone: 'ok' | 'danger' | 'faint'; title?: string; ago?: string | null }
  const stateOf = (e: (typeof vault)[number]): VaultState => {
    if (e.corrupt) return { label: t('set.vault.state.corrupt'), tone: 'danger', title: t('set.vault.state.corrupt.h') }
    if (e.revoked) return { label: t('set.vault.state.revoked'), tone: 'danger', title: t('set.vault.state.revoked.h') }
    if (e.lastOkAt) return { label: t('set.vault.state.ok'), tone: 'ok', ago: relTime(e.lastOkAt) }
    return { label: t('set.vault.state.unknown'), tone: 'faint' }
  }

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <SectionTitle title={t('set.vault')} hint={t('set.vault.desc')} />
        <button
          className="btn-ghost shrink-0 !px-2 !py-1.5 text-[12px]"
          onClick={() => setShowGuide((v) => !v)}
          title={t('set.vault.cookieHelp')}
        >
          <HelpCircle className="size-4" /> {t('set.vault.cookieHelp')}
        </button>
      </div>

      {!info.encryptionAvailable && (
        <div className="mb-3 flex items-start gap-2 rounded-lg border border-warn/30 bg-warn/10 p-3 text-[12px] text-warn">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" />
          <span>{t('set.vault.noenc')}</span>
        </div>
      )}

      <div className={cx('gap-4', showGuide && 'grid lg:grid-cols-[1fr_320px]')}>
        <div>
          <div className="space-y-2">
            {vault.length === 0 && !adding && (
              <p className="text-[12.5px] text-faint">{t('set.vault.empty')}</p>
            )}
            {vault.map((e) => (
              <div key={e.id} className="rounded-lg border border-line/10 bg-raised/40 px-3 py-2">
                <div className="flex items-center gap-3">
                  <KeyRound className="size-4 shrink-0 text-accent" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-medium text-ink">{e.label}</span>
                      {e.username && <span className="truncate text-[11px] text-faint">@{e.username}</span>}
                      <span
                        className={cx(
                          'ml-auto shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium',
                          e.hasCookie ? 'bg-ok/15 text-ok' : 'bg-white/5 text-faint'
                        )}
                      >
                        {e.hasCookie ? t('set.vault.cookieSet') : t('set.vault.cookieNone')}
                      </span>
                      {e.hasSession && (
                        <span className="shrink-0 rounded-full bg-ok/15 px-2 py-0.5 text-[10px] font-medium text-ok" title={t('tok.sessionLinked')}>
                          {t('set.vault.session')}
                        </span>
                      )}
                    </div>
                    <div className="truncate font-mono text-[11px] text-faint">
                      {revealed[e.id] ?? '••••••••••••••••••••••••••••'}
                    </div>
                    {(() => {
                      const st = stateOf(e)
                      return (
                        <div className="mt-1 flex items-center gap-2 text-[10.5px]">
                          <span
                            className={cx(
                              'shrink-0 rounded-full px-1.5 py-0.5 font-medium',
                              st.tone === 'ok' && 'bg-ok/15 text-ok',
                              st.tone === 'danger' && 'bg-danger/15 text-danger',
                              st.tone === 'faint' && 'bg-white/5 text-faint'
                            )}
                            title={st.title}
                          >
                            {st.label}
                          </span>
                          {st.ago && (
                            <span className="truncate text-faint">{t('set.vault.state.okAgo', { ago: st.ago })}</span>
                          )}
                        </div>
                      )
                    })()}
                  </div>
                  {e.hasSession && (
                    <button
                      className="btn-ghost !px-2 !py-1.5 hover:!text-accent"
                      title={t('tok.reconnect')}
                      disabled={reconnecting === e.id}
                      onClick={() => reconnect(e.id)}
                    >
                      <RefreshCw className={cx('size-4', reconnecting === e.id && 'animate-spin')} />
                    </button>
                  )}
                  <button
                    className="btn-ghost !px-2 !py-1.5"
                    title={revealed[e.id] ? t('set.vault.hide') : t('set.vault.reveal')}
                    onClick={() => toggleReveal(e.id)}
                  >
                    {revealed[e.id] ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                  <button
                    className={cx('btn-ghost !px-2 !py-1.5', editingToken === e.id && '!text-accent')}
                    title={t('set.vault.tokenEdit')}
                    onClick={() => {
                      setEditingCookie(null)
                      setEditingToken((c) => (c === e.id ? null : e.id))
                    }}
                  >
                    <Pencil className="size-4" />
                  </button>
                  <button
                    className={cx('btn-ghost !px-2 !py-1.5', editingCookie === e.id && '!text-accent')}
                    title={t('set.vault.cookieEdit')}
                    onClick={() => {
                      setEditingToken(null)
                      setEditingCookie((c) => (c === e.id ? null : e.id))
                    }}
                  >
                    <Cookie className="size-4" />
                  </button>
                  <button
                    className="btn-ghost !px-2 !py-1.5 hover:!text-danger"
                    title={t('set.vault.remove')}
                    onClick={async () => {
                      await window.api.vault.remove(e.id)
                      await refreshVault()
                    }}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
                {editingToken === e.id && (
                  <TokenEditor
                    id={e.id}
                    onSaved={async () => {
                      setEditingToken(null)
                      setRevealed((r) => {
                        const next = { ...r }
                        delete next[e.id]
                        return next
                      })
                      await refreshVault()
                    }}
                  />
                )}
                {editingCookie === e.id && (
                  <CookieEditor
                    id={e.id}
                    onSaved={async () => {
                      setEditingCookie(null)
                      await refreshVault()
                    }}
                  />
                )}
              </div>
            ))}
          </div>

          {adding ? (
            <div className="mt-3 space-y-2 rounded-lg border border-line/10 bg-raised/40 p-3">
              <input className="input" placeholder={t('set.vault.label')} value={label} onChange={(e) => setLabel(e.target.value)} />
              <input
                className="input font-mono"
                type="password"
                placeholder={t('set.vault.token')}
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
              <input className="input" placeholder={t('set.vault.username')} value={username} onChange={(e) => setUsername(e.target.value)} />
              <input
                className="input font-mono text-[11px]"
                placeholder={t('set.vault.cookie')}
                value={cookie}
                onChange={(e) => setCookie(e.target.value)}
              />
              <div className="flex justify-end gap-2">
                <button className="btn-ghost" onClick={() => setAdding(false)}>
                  {t('set.vault.cancel')}
                </button>
                <button className="btn-primary" disabled={busy || !token.trim()} onClick={save}>
                  {t('set.vault.save')}
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn-primary" disabled={!info.encryptionAvailable || logging} onClick={addViaLogin} title={t('tok.loginHint')}>
                {logging ? <Loader2 className="size-4 animate-spin" /> : <LogIn className="size-4" />}
                {t('tok.login')}
              </button>
              <button className="btn-quiet" disabled={!info.encryptionAvailable} onClick={() => setAdding(true)}>
                <Plus className="size-4" /> {t('set.vault.add')}
              </button>
            </div>
          )}
        </div>

        {showGuide && <CookieGuide />}
      </div>
    </Card>
  )
}

function Diagnostics(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<UpState | null>(null)
  const [copied, setCopied] = useState(false)
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    let alive = true
    window.updater.getState().then((s) => alive && setState(s))
    const off = window.updater.onEvent(setState)
    return () => {
      alive = false
      off()
    }
  }, [])

  const copyPath = async (): Promise<void> => {
    if (!state?.logFile) return
    await navigator.clipboard.writeText(state.logFile)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  const check = async (): Promise<void> => {
    setChecking(true)
    const s = await window.updater.check()
    setState(s)
    setChecking(false)
  }

  const isDev = state?.status === 'dev'

  return (
    <Card>
      <SectionTitle title={t('set.diag')} hint={t('set.diag.desc')} />

      <div className="space-y-3">
        <Row label={t('set.diag.version')}>
          <span className="font-mono text-[12.5px] text-ink">{state?.currentVersion ?? '…'}</span>
        </Row>

        <div className="rounded-lg border border-line/10 bg-raised/40 p-3">
          <div className="mb-1 flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-faint">
            <FileText className="size-3.5" /> {t('set.diag.path')}
          </div>
          <div className="break-all font-mono text-[11.5px] text-muted">
            {state?.logFile ?? t('set.diag.nolog')}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              className="btn-primary"
              disabled={!state?.logFile}
              onClick={() => window.updater.openLogs()}
            >
              <FolderOpen className="size-4" /> {t('set.diag.open')}
            </button>
            <button className="btn-quiet" disabled={!state?.logFile} onClick={copyPath}>
              <Copy className="size-4" /> {copied ? t('set.diag.copied') : t('set.diag.copy')}
            </button>
          </div>
        </div>

        <Row label={t('set.diag.status')}>
          <UpdateStatus state={state} />
        </Row>

        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-quiet" disabled={checking || isDev} onClick={check}>
            <RefreshCw className={cx('size-4', checking && 'animate-spin')} />
            {checking ? t('set.diag.checking') : t('set.diag.check')}
          </button>
          <button className="btn-quiet" onClick={openWhatsNew}>
            <Sparkles className="size-4" /> {t('set.diag.whatsnew')}
          </button>
          <button className="btn-quiet" onClick={openRoadmap}>
            <Rocket className="size-4" /> {t('set.diag.roadmap')}
          </button>
          {isDev && <span className="text-[12px] text-faint">{t('set.diag.dev')}</span>}
        </div>
      </div>
    </Card>
  )
}

/** Live one-line update status, driven by autoUpdater events. */
function UpdateStatus({ state }: { state: UpState | null }): ReactNode {
  const { t } = useApp()
  const status: UpStatus = state?.status ?? 'idle'
  const nv = state?.newVersion

  const map: Record<UpStatus, { icon: ReactNode; tone: string; text: string }> = {
    idle: { icon: <RefreshCw className="size-3.5" />, tone: 'text-faint', text: t('set.diag.st.idle') },
    dev: { icon: <FileText className="size-3.5" />, tone: 'text-faint', text: t('set.diag.st.dev') },
    checking: { icon: <RefreshCw className="size-3.5 animate-spin" />, tone: 'text-info', text: t('set.diag.st.checking') },
    uptodate: { icon: <CheckCircle2 className="size-3.5" />, tone: 'text-ok', text: t('set.diag.st.uptodate') },
    available: { icon: <Download className="size-3.5" />, tone: 'text-info', text: t('set.diag.st.available', { v: nv ?? '?' }) },
    downloading: {
      icon: <Download className="size-3.5 animate-pulse" />,
      tone: 'text-info',
      text: t('set.diag.st.downloading', { v: nv ?? '?', p: Math.round(state?.progress ?? 0) })
    },
    downloaded: { icon: <CheckCircle2 className="size-3.5" />, tone: 'text-ok', text: t('set.diag.st.downloaded', { v: nv ?? '?' }) },
    error: { icon: <AlertTriangle className="size-3.5" />, tone: 'text-danger', text: t(state?.error || 'set.diag.st.error') }
  }
  const s = map[status]

  return (
    <span className={cx('inline-flex items-center gap-1.5 text-[12.5px]', s.tone)}>
      {s.icon}
      {s.text}
    </span>
  )
}

export function SettingsPage(): ReactNode {
  const { t, settings, updateSettings } = useApp()
  const owner = useOwner() === true
  return (
    <div className="space-y-5">
      <h1 className="text-[22px] font-bold text-ink">{t('set.title')}</h1>

      <Card>
        <SectionTitle title={t('set.appearance')} />
        <div className="divide-y divide-line/[0.06]">
          <Row label={t('set.language')}>
            <Segmented
              value={settings.lang}
              onChange={(v) => updateSettings({ lang: v })}
              options={LANGS.map((l) => ({ value: l, label: l.toUpperCase() }))}
            />
          </Row>
          <Row label={t('set.theme')}>
            <Segmented
              value={settings.theme}
              onChange={(v) => updateSettings({ theme: v })}
              options={THEMES.map((th) => ({ value: th, label: t(`set.theme.${th}`) }))}
            />
          </Row>
          <Row label={t('set.accent')}>
            <AccentPicker />
          </Row>
          <Row label={t('set.compact')}>
            <Toggle on={settings.compact} onChange={(v) => updateSettings({ compact: v })} label={t('set.compact')} />
          </Row>
          <Row label={t('set.reduceMotion')}>
            <Toggle on={settings.reduceMotion} onChange={(v) => updateSettings({ reduceMotion: v })} label={t('set.reduceMotion')} />
          </Row>
          <Row label={t('set.festive')} hint={t('set.festive.hint')}>
            {/* the admin's seven choices wrap instead of squeezing the hint */}
            <div className={owner ? 'flex max-w-[330px] justify-end' : undefined}>
              <Segmented<FestiveChoice>
                value={festiveChoice(settings.festive, settings.decor, owner)}
                onChange={(v) => updateSettings(v === 'auto' || v === 'off' ? { festive: v } : { festive: 'on', decor: v })}
                options={(['auto', 'off', ...(owner ? DECORS : [])] as const).map((v) => ({
                  value: v,
                  label: t(`set.festive.${v}`)
                }))}
              />
            </div>
          </Row>
          {(owner || settings.secret500k || settings.secretIcon) && (
            <Row label={t('set.secretSkin')} hint={t(owner ? 'set.secretSkin.hint.owner' : 'set.secretSkin.hint')}>
              <Segmented
                value={settings.secretSkin}
                onChange={(v) => updateSettings({ secretSkin: v })}
                options={[
                  { value: 'none' as const, label: t('set.secretSkin.none') },
                  ...(owner || settings.secret500k ? [{ value: 's500k' as const, label: t('set.secretSkin.s500k') }] : []),
                  ...(owner || settings.secretIcon ? [{ value: 's1b' as const, label: t('set.secretSkin.s1b') }] : [])
                ]}
              />
            </Row>
          )}
        </div>
      </Card>

      <Card>
        <SectionTitle title={t('set.background')} hint={t('set.background.desc')} />
        <div className="divide-y divide-line/[0.06]">
          <Row label={t('set.tray')} hint={t('set.tray.hint')}>
            <Toggle on={settings.closeToTray} onChange={(v) => updateSettings({ closeToTray: v })} label={t('set.tray')} />
          </Row>
          <Row label={t('set.autostart')} hint={t('set.autostart.hint')}>
            <Toggle on={settings.launchAtLogin} onChange={(v) => updateSettings({ launchAtLogin: v })} label={t('set.autostart')} />
          </Row>
          <Row label={t('set.awake')} hint={t('set.awake.hint')}>
            <Toggle on={settings.keepAwake} onChange={(v) => updateSettings({ keepAwake: v })} label={t('set.awake')} />
          </Row>
        </div>
      </Card>

      <Vault />

      <Diagnostics />

      <Card>
        <SectionTitle title={t('set.about')} />
        <p className="text-[12.5px] leading-relaxed text-muted">{t('set.about.body')}</p>
      </Card>
    </div>
  )
}
