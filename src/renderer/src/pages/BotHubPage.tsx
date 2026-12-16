import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  Bot,
  Plug,
  PlugZap,
  Plus,
  Search,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X
} from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Row, Toggle, EmptyState, Field } from '../components/ui'
import { ModuleIcon } from '../components/ModuleIcon'
import { BotCustomize } from '../components/BotCustomize'
import type { ModuleId } from '@shared/modules'
import type { BhLink, BhState } from '@shared/bots'
import type { SvmState } from '@shared/servermod'
import type { TwState } from '@shared/twitch'

const EMPTY: BhState = {
  encryptionOk: true,
  bots: [],
  live: {},
  features: [],
  catalog: []
}

const LINK_STYLE: Record<BhLink, string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  live: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

const DOT: Record<BhLink, string> = {
  offline: 'bg-zinc-500',
  connecting: 'bg-amber-400 animate-pulse',
  live: 'bg-emerald-400 shadow-[0_0_8px] shadow-emerald-400/60',
  error: 'bg-rose-400'
}

// ----------------------------------------------------------------- add bot form
function AddBot({ onAdded }: { onAdded: () => void }): ReactNode {
  const { t } = useApp()
  const [label, setLabel] = useState('')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const add = async (): Promise<void> => {
    if (!token.trim()) return
    setBusy(true)
    setMsg(null)
    try {
      const r = await window.bothub.addBot(label, token)
      if (r.ok) {
        setLabel('')
        setToken('')
        setMsg(t('bh.bots.added'))
        onAdded()
      } else {
        setMsg(t('bh.bots.invalid'))
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2.5 border-t border-line/10 pt-4">
      <Field label={t('bh.bots.label')}>
        <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="MyBot" />
      </Field>
      <Field label={t('bh.bots.token')} hint={t('bh.bots.tokenHint')}>
        <input
          className="input"
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="MTA…"
        />
      </Field>
      <div className="flex items-center justify-between gap-3">
        {msg && <span className="text-[11.5px] text-muted">{msg}</span>}
        <button className="btn-primary ml-auto" disabled={busy || !token.trim()} onClick={add}>
          <Plus className="size-4" /> {t('bh.bots.add')}
        </button>
      </div>
    </div>
  )
}

export function BotHubPage(): ReactNode {
  const { t, navigate } = useApp()
  const [state, setState] = useState<BhState>(EMPTY)
  const [svm, setSvm] = useState<SvmState | null>(null)
  const [tw, setTw] = useState<TwState | null>(null)
  const [query, setQuery] = useState('')
  const [openBot, setOpenBot] = useState<string | null>(null)

  useEffect(() => {
    void window.bothub.getState().then(setState)
    return window.bothub.onEvent(setState)
  }, [])
  useEffect(() => {
    void window.servermod.getState().then(setSvm)
    return window.servermod.onEvent(setSvm)
  }, [])
  useEffect(() => {
    void window.twitch.getState().then(setTw)
    return window.twitch.onEvent(setTw)
  }, [])

  const refreshTw = (): void => void window.twitch.getState().then(setTw)
  const setKeepOnline = (on: boolean): void => void window.twitch.setKeepOnline(on).then(setTw)

  const svmBot = (id: string): { enabled: boolean } | undefined => svm?.bots.find((b) => b.id === id)
  const openGestion = (id: string): void => void window.servermod.setBot(id).then(() => navigate('servermod' as ModuleId))
  const toggleGestion = (id: string, on: boolean): void => void window.servermod.setBotEnabled(id, on).then(setSvm)

  const setEnabled = (id: string, on: boolean): void => {
    void window.bothub.setEnabled(id, on).then(setState)
  }
  const removeBot = (id: string): void => void window.bothub.removeBot(id).then(setState)
  const preview = (id: string): void => void window.bothub.preview(id).then(setState)
  const unpreview = (id: string): void => void window.bothub.unpreview(id).then(setState)

  const q = query.trim().toLowerCase()
  const bots = useMemo(
    () =>
      state.bots.filter(
        (b) =>
          !q ||
          b.label.toLowerCase().includes(q) ||
          (b.botName ?? '').toLowerCase().includes(q)
      ),
    [state.bots, q]
  )
  const features = useMemo(
    () => state.features.filter((f) => !q || t(f.nameKey).toLowerCase().includes(q)),
    [state.features, q, t]
  )
  const catalog = useMemo(
    () =>
      state.catalog.filter(
        (c) => !q || t(c.nameKey).toLowerCase().includes(q) || t(c.descKey).toLowerCase().includes(q)
      ),
    [state.catalog, q, t]
  )

  const activeScripts = state.features.filter((f) => f.enabled).length
  const hasBots = state.bots.length > 0

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Bot className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.bothub.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('bh.subtitle')}</p>
        </div>
      </header>

      {!state.encryptionOk && (
        <Card className="border border-danger/30 !bg-danger/5">
          <p className="text-[12.5px] text-danger">{t('bh.encWarn')}</p>
        </Card>
      )}

      {/* Shared bot vault: one card per bot, with live status + servers + preview */}
      <Card>
        <SectionTitle title={t('bh.bots.title')} hint={t('bh.bots.hint')} />
        {hasBots && (
          <Row label={t('tw.keep.title')} hint={t('tw.keep.hint')}>
            <Toggle on={tw?.keepOnline ?? false} onChange={setKeepOnline} label={t('bh.enable')} />
          </Row>
        )}
        {!hasBots ? (
          <EmptyState icon={<Bot className="size-6" />} text={t('bh.bots.none')} />
        ) : (
          <div className="space-y-2">
            {bots.map((b) => {
              const lv = state.live[b.id]
              const link: BhLink = lv?.link ?? 'offline'
              const online = link === 'live'
              const twBot = tw?.bots.find((x) => x.id === b.id)
              return (
                <div key={b.id} className="panel overflow-hidden">
                  <div className="flex flex-wrap items-center gap-3 p-3">
                  <div className="relative shrink-0">
                    {b.botAvatar ? (
                      <img src={b.botAvatar} alt="" className="size-10 rounded-full border border-accent/20 object-cover" />
                    ) : (
                      <span className="grid size-10 place-items-center rounded-full bg-accent/15 text-accent">
                        <Bot className="size-5" />
                      </span>
                    )}
                    <span className={cx('absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-surface', DOT[link])} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-semibold text-ink">{b.label}</div>
                    <div className="truncate text-[11px] text-faint">
                      {b.botName ? `@${b.botName}` : t('bh.bots.unknown')}
                      {b.botUserId ? ` · ${b.botUserId}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {lv && online && (
                      <span className="chip flex items-center gap-1 text-[11px]">
                        <Server className="size-3" /> {lv.guilds}
                      </span>
                    )}
                    <span className={cx('rounded-full px-2.5 py-0.5 text-[10.5px] font-medium ring-1', LINK_STYLE[link])}>
                      {t(`bh.link.${link}`)}
                    </span>
                    {svmBot(b.id) && (
                      <span className="flex items-center gap-1.5 rounded-lg border border-line/10 px-2 py-1" title={t('bh.gestion.hint')}>
                        <button className="flex items-center gap-1 text-[11.5px] font-medium text-ink/80 transition hover:text-accent" onClick={() => openGestion(b.id)}>
                          <ShieldCheck className="size-3.5" /> {t('bh.gestion')}
                        </button>
                        <Toggle on={svmBot(b.id)?.enabled ?? false} onChange={(v) => toggleGestion(b.id, v)} />
                      </span>
                    )}
                    {twBot && (
                      <button
                        className={cx('btn-quiet !py-1.5 text-[12px]', openBot === b.id && '!text-accent')}
                        onClick={() => setOpenBot(openBot === b.id ? null : b.id)}
                        title={t('tw.cust.title')}
                      >
                        <SlidersHorizontal className="size-4" />
                      </button>
                    )}
                    {lv?.previewing ? (
                      <button className="btn-quiet !py-1.5 text-[12px]" onClick={() => unpreview(b.id)} title={t('bh.preview.stop')}>
                        <PlugZap className="size-4" /> {t('bh.preview.stop')}
                      </button>
                    ) : (
                      <button className="btn-quiet !py-1.5 text-[12px]" onClick={() => preview(b.id)} title={t('bh.preview')}>
                        <Plug className="size-4" /> {t('bh.preview')}
                      </button>
                    )}
                    <button
                      className="btn-ghost !px-2 !py-1.5 hover:!text-danger"
                      title={t('bh.bots.remove')}
                      onClick={() => removeBot(b.id)}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                  {link === 'error' && lv?.detail && (
                    <div className="w-full text-[11px] text-rose-300/80">{lv.detail}</div>
                  )}
                  </div>
                  {openBot === b.id && twBot && <BotCustomize b={twBot} refresh={refreshTw} />}
                </div>
              )
            })}
          </div>
        )}
        <AddBot onAdded={() => window.bothub.getState().then(setState)} />
      </Card>

      {/* Search */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-faint" />
        <input
          className="input !pl-10 !pr-9"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('bh.search')}
          aria-label={t('bh.search')}
        />
        {query && (
          <button
            className="btn-ghost absolute right-1.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center !px-0"
            onClick={() => setQuery('')}
            aria-label={t('bh.search.clear')}
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      {/* Bot scripts wired into the hub */}
      <Card>
        <SectionTitle title={t('bh.features')} hint={t('bh.features.active', { n: activeScripts })} />
        {features.length === 0 ? (
          <EmptyState icon={<Bot className="size-6" />} text={q ? t('bh.search.empty') : t('bh.noFeature')} />
        ) : (
          <div className="space-y-1">
            {features.map((f) => (
              <Row key={f.id} label={t(f.nameKey)} hint={f.link === 'error' && f.detail ? f.detail : t(`bh.link.${f.link}`)}>
                <div className="flex items-center gap-2.5">
                  <span className={cx('size-2.5 shrink-0 rounded-full', DOT[f.link])} title={t(`bh.link.${f.link}`)} />
                  <Toggle on={f.enabled} onChange={(v) => setEnabled(f.id, v)} label={t('bh.enable')} />
                </div>
              </Row>
            ))}
          </div>
        )}
      </Card>

      {/* Every other bot script, with a shortcut to its own page */}
      <Card>
        <SectionTitle title={t('bh.catalog')} hint={t('bh.catalog.hint')} />
        {catalog.length === 0 ? (
          <EmptyState icon={<Bot className="size-6" />} text={q ? t('bh.search.empty') : t('bh.catalog.empty')} />
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {catalog.map((c) => (
              <button
                key={c.id}
                onClick={() => navigate(c.id as ModuleId)}
                className="group flex items-center gap-3 rounded-xl border border-line/10 bg-black/10 px-3.5 py-2.5 text-left transition hover:border-accent/40 hover:bg-white/[0.04]"
              >
                <span className="glyph-tile size-9 shrink-0">
                  <ModuleIcon name={c.icon} className="size-[18px]" />
                </span>
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{t(c.nameKey)}</span>
                <ArrowRight className="size-4 shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-accent" />
              </button>
            ))}
          </div>
        )}
      </Card>

      <p className="px-1 text-[11.5px] leading-relaxed text-faint">{t('bh.note')}</p>
    </div>
  )
}
