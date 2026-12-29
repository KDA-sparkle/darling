import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  Bot,
  ChevronDown,
  Plug,
  PlugZap,
  Plus,
  Search,
  Server,
  Trash2,
  UserCog,
  X
} from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Row, Toggle, EmptyState, Field } from '../components/ui'
import { ModuleIcon } from '../components/ModuleIcon'
import { BotCustomize } from '../components/BotCustomize'
import { ModuleChips, ModuleList } from '../components/BotModules'
import { MODULE_BY_ID } from '@shared/modules'
import { BOT_MODULE_IDS, CAUSES } from '@shared/botmodules'
import type { BhLink, BhState } from '@shared/bots'
import type { TwState } from '@shared/twitch'

const EMPTY: BhState = {
  encryptionOk: true,
  bots: [],
  live: {},
  modules: {}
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

let keptOpen: Record<string, boolean> = {}

export function BotHubPage(): ReactNode {
  const { t, navigate } = useApp()
  const [state, setState] = useState<BhState>(EMPTY)
  const [tw, setTw] = useState<TwState | null>(null)
  const [query, setQuery] = useState('')
  const [openBot, setOpenBot] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  // Kept while the app runs, so coming back from a module page finds the card as it was.
  const [expanded, setExpandedState] = useState(keptOpen)
  const setExpanded = (next: Record<string, boolean>): void => {
    keptOpen = next
    setExpandedState(next)
  }

  useEffect(() => {
    void window.bothub.getState().then(setState)
    return window.bothub.onEvent(setState)
  }, [])
  useEffect(() => {
    void window.twitch.getState().then(setTw)
    return window.twitch.onEvent(setTw)
  }, [])

  const refreshTw = (): void => void window.twitch.getState().then(setTw)
  const setKeepOnline = (on: boolean): void => void window.twitch.setKeepOnline(on).then(setTw)

  const cancelRemove = (id: string): void => {
    setRemoving(null)
    document.getElementById(`bh-remove-${id}`)?.focus()
  }
  const removeBot = (id: string): void => {
    setRemoving(null)
    void window.bothub.removeBot(id).then(setState)
  }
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
        <Row label={t('tw.keep.title')} hint={t('tw.keep.hint')}>
          <Toggle on={tw?.keepOnline ?? false} onChange={setKeepOnline} label={t('tw.keep.title')} />
        </Row>
        {!hasBots ? (
          <EmptyState icon={<Bot className="size-6" />} text={t('bh.bots.none')} />
        ) : (
          <div className="space-y-3">
            {hasBots && state.bots.length > 1 && (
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
            )}
            {!bots.length && <EmptyState icon={<Bot className="size-6" />} text={t('bh.search.empty')} />}
            {bots.map((b) => {
              const lv = state.live[b.id]
              const link: BhLink = lv?.link ?? 'offline'
              const online = link === 'live'
              const twBot = tw?.bots.find((x) => x.id === b.id)
              const modules = state.modules[b.id] ?? []
              const unfolded = expanded[b.id] ?? false
              const stopping = modules.filter((m) => m.on)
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
                    <div className="min-w-[120px] flex-1">
                      <div className="truncate text-[13.5px] font-semibold text-ink">{b.label}</div>
                      <div className="truncate text-[11px] text-faint">
                        {b.botName ? `@${b.botName}` : t('bh.bots.unknown')}
                        {b.botUserId ? ` · ${b.botUserId}` : ''}
                      </div>
                    </div>
                    <div className="ml-auto flex items-center gap-2">
                      {lv && online && (
                        <span className="chip flex items-center gap-1 text-[11px]">
                          <Server className="size-3" /> {lv.guilds}
                        </span>
                      )}
                      <span className={cx('rounded-full px-2.5 py-0.5 text-[10.5px] font-medium ring-1', LINK_STYLE[link])}>
                        {t(`bh.link.${link}`)}
                      </span>
                      {twBot && (
                        <button
                          className={cx('btn-quiet !py-1.5 text-[12px]', openBot === b.id && '!text-accent')}
                          onClick={() => setOpenBot(openBot === b.id ? null : b.id)}
                          title={t('tw.cust.title')}
                          aria-label={t('tw.cust.title')}
                          aria-expanded={openBot === b.id}
                        >
                          <UserCog className="size-4" />
                        </button>
                      )}
                      <button
                        className="btn-quiet !py-1.5 text-[12px]"
                        onClick={() => (lv?.previewing ? unpreview(b.id) : preview(b.id))}
                        title={t(lv?.previewing ? 'bh.preview.stop' : 'bh.preview')}
                      >
                        {lv?.previewing ? <PlugZap className="size-4" /> : <Plug className="size-4" />}
                        {t(lv?.previewing ? 'bh.preview.stop' : 'bh.preview')}
                      </button>
                      <button
                        id={`bh-remove-${b.id}`}
                        className="btn-ghost !px-2 !py-1.5 hover:!text-danger"
                        title={t('bh.bots.remove')}
                        aria-label={`${t('bh.bots.remove')} ${b.label}`}
                        onClick={() => setRemoving(b.id)}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                    {link === 'error' && lv?.detail && <div className="w-full text-[11px] text-danger">{t(CAUSES[lv.detail] ?? lv.detail)}</div>}
                  </div>
                  {removing === b.id && (
                    <div className="flex flex-wrap items-center gap-2 border-t border-danger/30 bg-danger/5 p-3" role="alertdialog"
                      aria-label={t('bh.bots.remove')}
                      onKeyDown={(e) => e.key === 'Escape' && cancelRemove(b.id)}
                    >
                      <span className="min-w-[200px] flex-1 text-[12.5px] text-ink">
                        {stopping.length
                          ? t('bh.remove.stops', { bot: b.label, names: stopping.map((m) => t(`bh.m.${m.id}`)).join(', ') })
                          : t('bh.remove.confirm', { bot: b.label })}
                      </span>
                      <button className="btn-ghost" autoFocus onClick={() => cancelRemove(b.id)}>
                        {t('tts.cancel')}
                      </button>
                      <button className="btn-quiet !text-danger" onClick={() => removeBot(b.id)}>
                        <Trash2 className="size-4" /> {t('bh.bots.remove')}
                      </button>
                    </div>
                  )}
                  {openBot === b.id && twBot && <BotCustomize b={twBot} refresh={refreshTw} />}
                  <button
                    className="flex min-h-10 w-full flex-wrap items-center gap-2 border-t border-line/10 px-3 py-2 text-left transition hover:bg-accent/5 focus-visible:-outline-offset-2"
                    onClick={() => setExpanded({ ...expanded, [b.id]: !unfolded })}
                    aria-expanded={unfolded}
                  >
                    <span className="text-[12.5px] font-semibold text-ink">{t('bh.modules')}</span>
                    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                      <ModuleChips modules={modules} />
                    </span>
                    <ChevronDown className={cx('size-4 shrink-0 text-faint transition', unfolded && 'rotate-180')} />
                  </button>
                  {unfolded && (
                    <div className="border-t border-line/10 px-3">
                      <ModuleList botId={b.id} botName={b.label} modules={modules} />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
        <AddBot onAdded={() => window.bothub.getState().then(setState)} />
      </Card>

      {/* With no bot yet, the module pages stay one click away. */}
      {!hasBots && (
        <Card>
          <SectionTitle title={t('bh.pages')} hint={t('bh.pages.hint')} />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {BOT_MODULE_IDS.map((id) => (
              <button
                key={id}
                onClick={() => navigate(id)}
                className="panel flex min-h-12 items-center gap-3 px-3.5 py-2.5 text-left transition hover:border-accent/40"
              >
                <ModuleIcon name={MODULE_BY_ID[id].icon} className="size-[18px] shrink-0 text-accent" />
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{t(`bh.m.${id}`)}</span>
                <ArrowRight className="size-4 shrink-0 text-faint" />
              </button>
            ))}
          </div>
        </Card>
      )}

      <p className="px-1 text-[11.5px] leading-relaxed text-faint">{t('bh.note')}</p>
    </div>
  )
}
