import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Bell,
  Check,
  ChevronDown,
  Image as ImageIcon,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Server,
  SlidersHorizontal,
  ShieldCheck,
  Trash2,
  Tv,
  Twitch as TwitchIcon
} from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, ConsoleBox, Field, PageHeader, SectionTitle, Segmented, Toggle } from '../components/ui'
import {
  TW_ACTIVITY_TYPES,
  TW_DEFAULT_TEMPLATE,
  type TwBot,
  type TwBotActivityType,
  type TwBotGuild,
  type TwBotStatus,
  type TwGuildChannels,
  type TwMentionKind,
  type TwState,
  type TwWatch
} from '@shared/twitch'

// ------------------------------------------------------------------ bots card
function BotsCard({ s, refresh }: { s: TwState; refresh: () => void }): ReactNode {
  const { t } = useApp()
  const [label, setLabel] = useState('')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [presence, setPresence] = useState(s.presenceText)
  const [openBot, setOpenBot] = useState<string | null>(null)

  useEffect(() => setPresence(s.presenceText), [s.presenceText])

  const add = async (): Promise<void> => {
    if (!token.trim()) return
    setBusy(true)
    setMsg(null)
    try {
      const r = await window.twitch.addBot(label, token)
      if (r.ok) {
        setLabel('')
        setToken('')
        setMsg(t('tw.bots.added'))
        refresh()
      } else {
        setMsg(t('tw.bots.invalid'))
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="space-y-4">
      <SectionTitle title={t('tw.bots.title')} />
      {s.bots.length === 0 ? (
        <p className="text-[12.5px] text-faint">{t('tw.bots.none')}</p>
      ) : (
        <div className="space-y-2">
          {s.bots.map((b) => (
            <div key={b.id} className="panel overflow-hidden p-0">
              <div className="flex items-center gap-3 p-2.5">
                {b.botAvatar ? (
                  <img src={b.botAvatar} alt="" className="size-7 rounded-full" />
                ) : (
                  <span className="grid size-7 place-items-center rounded-full bg-accent/15 text-accent">
                    <Tv className="size-4" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={cx(
                        'size-2 shrink-0 rounded-full',
                        b.online ? 'bg-emerald-400 shadow-[0_0_6px] shadow-emerald-400/60' : 'bg-zinc-600'
                      )}
                      title={b.online ? t('tw.keep.on') : t('tw.keep.off')}
                    />
                    <div className="truncate text-[13px] font-medium text-ink">{b.label}</div>
                  </div>
                  {b.botName && <div className="truncate text-[11px] text-faint">@{b.botName}</div>}
                </div>
                <button
                  className={cx('btn-ghost !px-2 !py-1.5', openBot === b.id && '!text-accent')}
                  title={t('tw.cust.title')}
                  onClick={() => setOpenBot(openBot === b.id ? null : b.id)}
                >
                  <SlidersHorizontal className="size-4" />
                  <ChevronDown className={cx('size-3 transition-transform', openBot === b.id && 'rotate-180')} />
                </button>
                <button
                  className="btn-ghost !px-2 !py-1.5 hover:!text-danger"
                  title={t('tw.bots.remove')}
                  onClick={() => window.twitch.removeBot(b.id).then(refresh)}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
              {openBot === b.id && <BotCustomize b={b} refresh={refresh} />}
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2.5 border-t border-line/[0.06] pt-4">
        <Field label={t('tw.bots.label')}>
          <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Mon bot" />
        </Field>
        <Field label={t('tw.bots.token')} hint={t('tw.bots.tokenHint')}>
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
            <Plus className="size-4" /> {t('tw.bots.add')}
          </button>
        </div>
      </div>

      <div className="space-y-3 border-t border-line/[0.06] pt-4">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-ink">{t('tw.keep.title')}</div>
            <div className="text-[11.5px] leading-relaxed text-muted">{t('tw.keep.hint')}</div>
          </div>
          <Toggle
            on={s.keepOnline}
            onChange={(v) => window.twitch.setKeepOnline(v, presence).then(refresh)}
            label={t('tw.keep.title')}
          />
        </div>
        {s.keepOnline && (
          <Field label={t('tw.keep.activity')} hint={t('tw.keep.activityHint')}>
            <input
              className="input"
              value={presence}
              maxLength={128}
              placeholder="les lives Twitch 👀"
              onChange={(e) => setPresence(e.target.value)}
              onBlur={() => window.twitch.setKeepOnline(true, presence).then(refresh)}
            />
          </Field>
        )}
      </div>
    </Card>
  )
}

// ----------------------------------------------------------- bot customization
function BotCustomize({ b, refresh }: { b: TwBot; refresh: () => void }): ReactNode {
  const { t, settings } = useApp()
  const lang = settings.lang
  const [name, setName] = useState(b.botName ?? '')
  const [status, setStatus] = useState<TwBotStatus>(b.status)
  const [actType, setActType] = useState<TwBotActivityType>(b.activityType)
  const [actText, setActText] = useState(b.activityText)
  const [actUrl, setActUrl] = useState(b.activityUrl)
  const [guilds, setGuilds] = useState<TwBotGuild[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    setName(b.botName ?? '')
    setStatus(b.status)
    setActType(b.activityType)
    setActText(b.activityText)
    setActUrl(b.activityUrl)
  }, [b.id, b.botName, b.status, b.activityType, b.activityText, b.activityUrl])

  const savePresence = (patch: Partial<{ status: TwBotStatus; activityType: TwBotActivityType; activityText: string; activityUrl: string }>): void => {
    void window.twitch
      .setBotPresence(b.id, {
        status: patch.status ?? status,
        activityType: patch.activityType ?? actType,
        activityText: patch.activityText ?? actText,
        activityUrl: patch.activityUrl ?? actUrl
      })
      .then(refresh)
  }

  const run = async (key: string, fn: () => Promise<{ ok: boolean; error?: string }>): Promise<void> => {
    setBusy(key)
    setMsg(null)
    try {
      const r = await fn()
      if (!r.ok && r.error !== 'cancelled') setMsg(t('tw.cust.failed') + (r.error ? ` (${r.error})` : ''))
      else if (r.ok) setMsg(t('tw.cust.done'))
      refresh()
    } finally {
      setBusy(null)
    }
  }

  const loadGuilds = async (): Promise<void> => {
    setBusy('guilds')
    try {
      setGuilds(await window.twitch.listBotGuilds(b.id))
    } finally {
      setBusy(null)
    }
  }

  const streaming = actType === 'STREAMING'

  return (
    <div className="space-y-4 border-t border-line/[0.06] bg-black/20 p-4">
      {/* identity */}
      <div className="flex items-end gap-2">
        <Field label={t('tw.cust.username')}>
          <input className="input" value={name} maxLength={32} onChange={(e) => setName(e.target.value)} />
        </Field>
        <button
          className="btn-quiet mb-[1px] shrink-0"
          disabled={busy === 'name' || name.trim() === (b.botName ?? '')}
          onClick={() => run('name', () => window.twitch.setBotUsername(b.id, name))}
        >
          <Check className="size-4" /> {t('tw.cust.save')}
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn-quiet" disabled={busy === 'avatar'} onClick={() => run('avatar', () => window.twitch.setBotAvatar(b.id))}>
          <ImageIcon className="size-4" /> {t('tw.cust.avatar')}
        </button>
        <button className="btn-quiet" disabled={busy === 'banner'} onClick={() => run('banner', () => window.twitch.setBotBanner(b.id))}>
          <ImageIcon className="size-4" /> {t('tw.cust.banner')}
        </button>
        {msg && <span className="self-center text-[11.5px] text-muted">{msg}</span>}
      </div>

      {/* presence */}
      <Field label={t('tw.cust.status')} hint={t('tw.cust.statusHint')}>
        <Segmented<TwBotStatus>
          value={status}
          onChange={(v) => {
            setStatus(v)
            savePresence({ status: v })
          }}
          options={[
            { value: 'online', label: t('pr.status.online') },
            { value: 'idle', label: t('pr.status.idle') },
            { value: 'dnd', label: t('pr.status.dnd') },
            { value: 'invisible', label: t('pr.status.invisible') }
          ]}
        />
      </Field>
      <Field label={t('tw.cust.activity')}>
        <Segmented<TwBotActivityType>
          value={actType}
          onChange={(v) => {
            setActType(v)
            savePresence({ activityType: v })
          }}
          options={TW_ACTIVITY_TYPES.map((o) => ({ value: o.value, label: lang === 'en' ? o.en : o.fr }))}
        />
      </Field>
      <div className="grid gap-2 sm:grid-cols-2">
        <input
          className="input"
          value={actText}
          maxLength={128}
          placeholder={t('tw.cust.activityText')}
          onChange={(e) => setActText(e.target.value)}
          onBlur={() => savePresence({})}
        />
        {streaming && (
          <input
            className="input"
            value={actUrl}
            placeholder="https://www.twitch.tv/kda_sythra"
            onChange={(e) => setActUrl(e.target.value)}
            onBlur={() => savePresence({})}
          />
        )}
      </div>

      {/* guilds */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[12.5px] font-medium text-ink">{t('tw.cust.guilds')}</span>
          <button className="btn-ghost !px-2 !py-1 text-[11px]" disabled={busy === 'guilds'} onClick={loadGuilds}>
            <Server className="size-3.5" /> {guilds ? t('tw.cust.reload') : t('tw.cust.load')}
          </button>
        </div>
        {guilds && guilds.length === 0 && <p className="text-[11.5px] text-faint">{t('tw.cust.noGuilds')}</p>}
        {guilds && guilds.length > 0 && (
          <div className="max-h-52 space-y-1 overflow-y-auto">
            {guilds.map((g) => (
              <div key={g.id} className="flex items-center gap-2 rounded-md bg-black/25 px-2 py-1.5">
                {g.icon ? (
                  <img src={g.icon} alt="" className="size-5 rounded" />
                ) : (
                  <span className="grid size-5 place-items-center rounded bg-accent/15 text-[9px] text-accent">
                    {g.name.slice(0, 1)}
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate text-[12px] text-ink">{g.name}</span>
                {g.owner ? (
                  <span className="text-[10px] text-amber-400" title={t('tw.cust.owner')}>
                    👑
                  </span>
                ) : (
                  <button
                    className="btn-ghost !px-1.5 !py-1 text-[10px] hover:!text-danger"
                    title={t('tw.cust.leave')}
                    onClick={() =>
                      void window.twitch.leaveBotGuild(b.id, g.id).then(() => {
                        setGuilds((prev) => (prev ? prev.filter((x) => x.id !== g.id) : prev))
                      })
                    }
                  >
                    <LogOut className="size-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// --------------------------------------------------------------- twitch app card
function TwitchAppCard({ s, refresh }: { s: TwState; refresh: () => void }): ReactNode {
  const { t } = useApp()
  const [clientId, setClientId] = useState(s.twitch.clientId)
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => setClientId(s.twitch.clientId), [s.twitch.clientId])

  const save = async (): Promise<void> => {
    setBusy(true)
    setMsg(null)
    try {
      // Pass null for secret when left blank + one already stored (keep it).
      const secretArg = secret.trim() ? secret : s.twitch.hasSecret ? null : ''
      const r = await window.twitch.setTwitchApp(clientId, secretArg)
      setMsg(r.ok ? t('tw.app.ok') : r.error ?? 'error')
      setSecret('')
      refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="space-y-4">
      <SectionTitle title={t('tw.app.title')} hint={t('tw.app.hint')} />
      <Field label={t('tw.app.clientId')}>
        <input className="input" value={clientId} onChange={(e) => setClientId(e.target.value)} />
      </Field>
      <Field label={t('tw.app.secret')}>
        <input
          className="input"
          type="password"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          placeholder={s.twitch.hasSecret ? t('tw.app.secretSet') : ''}
        />
      </Field>
      <div className="flex items-center justify-between gap-3">
        {msg && <span className="text-[11.5px] text-muted">{msg}</span>}
        <button className="btn-primary ml-auto" disabled={busy || !clientId.trim()} onClick={save}>
          <ShieldCheck className="size-4" /> {t('tw.app.save')}
        </button>
      </div>
    </Card>
  )
}

// ------------------------------------------------------------------ watch form
const MENTIONS: TwMentionKind[] = ['none', 'everyone', 'here', 'role', 'user']

function WatchForm({
  s,
  edit,
  onDone
}: {
  s: TwState
  edit: TwWatch | null
  onDone: () => void
}): ReactNode {
  const { t } = useApp()
  const [login, setLogin] = useState(edit?.twitchLogin ?? '')
  const [botId, setBotId] = useState(edit?.botId ?? s.bots[0]?.id ?? '')
  const [guilds, setGuilds] = useState<TwGuildChannels[]>([])
  const [channelIds, setChannelIds] = useState<string[]>(edit?.channelIds ?? [])
  const [mentionKind, setMentionKind] = useState<TwMentionKind>(edit?.mentionKind ?? 'none')
  const [mentionId, setMentionId] = useState(edit?.mentionId ?? '')
  const [template, setTemplate] = useState(edit?.template ?? TW_DEFAULT_TEMPLATE)
  const [offline, setOffline] = useState(edit?.notifyOffline ?? false)
  const [loading, setLoading] = useState(false)

  const loadChannels = (id: string): void => {
    if (!id) return
    setLoading(true)
    window.twitch
      .listChannels(id)
      .then(setGuilds)
      .catch(() => setGuilds([]))
      .finally(() => setLoading(false))
  }
  useEffect(() => {
    if (botId) loadChannels(botId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const toggleChannel = (id: string): void =>
    setChannelIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const save = async (): Promise<void> => {
    if (!login.trim() || !botId || channelIds.length === 0) return
    await window.twitch.saveWatch({
      id: edit?.id,
      twitchLogin: login,
      botId,
      channelIds,
      mentionKind,
      mentionId,
      template,
      notifyOffline: offline
    })
    onDone()
  }

  return (
    <Card className="space-y-4">
      <SectionTitle title={edit ? t('tw.watch.title') : t('tw.watch.add')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('tw.watch.login')} hint={t('tw.watch.loginHint')}>
          <input className="input" value={login} onChange={(e) => setLogin(e.target.value)} placeholder="1mlovrr" />
        </Field>
        <Field label={t('tw.watch.bot')}>
          <select
            className="input"
            value={botId}
            onChange={(e) => {
              setBotId(e.target.value)
              setChannelIds([])
              loadChannels(e.target.value)
            }}
          >
            {s.bots.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[12.5px] font-medium text-ink">{t('tw.watch.channels')}</span>
          <button className="btn-quiet !py-1" onClick={() => loadChannels(botId)} disabled={loading || !botId}>
            <RefreshCw className={cx('size-3.5', loading && 'animate-spin')} /> {t('tw.watch.loadChannels')}
          </button>
        </div>
        {guilds.length === 0 ? (
          <p className="text-[11.5px] text-faint">{t('tw.watch.noChannels')}</p>
        ) : (
          <div className="max-h-52 space-y-3 overflow-y-auto rounded-lg border border-line/[0.06] bg-black/20 p-3">
            {guilds.map((g) => (
              <div key={g.guildId}>
                <div className="mb-1 flex items-center gap-2 text-[11.5px] font-semibold text-muted">
                  {g.guildIcon && <img src={g.guildIcon} alt="" className="size-4 rounded" />}
                  {g.guildName}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {g.channels.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => toggleChannel(c.id)}
                      className={cx(
                        'rounded-md px-2 py-1 text-[11.5px] transition',
                        channelIds.includes(c.id)
                          ? 'bg-accent/85 text-white'
                          : 'bg-raised/60 text-muted hover:text-ink'
                      )}
                    >
                      #{c.name}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('tw.watch.mention')}>
          <select className="input" value={mentionKind} onChange={(e) => setMentionKind(e.target.value as TwMentionKind)}>
            {MENTIONS.map((m) => (
              <option key={m} value={m}>
                {t(`tw.mention.${m}`)}
              </option>
            ))}
          </select>
        </Field>
        {(mentionKind === 'role' || mentionKind === 'user') && (
          <Field label={t('tw.watch.mentionId')}>
            <input className="input" value={mentionId} onChange={(e) => setMentionId(e.target.value)} placeholder="123456789012345678" />
          </Field>
        )}
      </div>

      <Field label={t('tw.watch.template')} hint={t('tw.watch.templateHint')}>
        <input className="input" value={template} onChange={(e) => setTemplate(e.target.value)} />
      </Field>

      <div className="flex items-center justify-between">
        <span className="text-[12.5px] text-ink">{t('tw.watch.offline')}</span>
        <Toggle on={offline} onChange={setOffline} />
      </div>

      <div className="flex justify-end gap-2">
        <button className="btn-ghost" onClick={onDone}>
          {t('tw.watch.cancel')}
        </button>
        <button className="btn-primary" disabled={!login.trim() || !botId || channelIds.length === 0} onClick={save}>
          {t('tw.watch.save')}
        </button>
      </div>
    </Card>
  )
}

// ------------------------------------------------------------------ watch row
function WatchRow({ w, s, onEdit }: { w: TwWatch; s: TwState; onEdit: () => void }): ReactNode {
  const { t } = useApp()
  const bot = s.bots.find((b) => b.id === w.botId)
  return (
    <div className="panel flex items-center gap-3 p-3">
      <span
        className={cx(
          'size-2.5 shrink-0 rounded-full',
          w.live ? 'animate-pulseDot bg-danger' : w.enabled ? 'bg-ok' : 'bg-faint'
        )}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 truncate text-[13px] font-medium text-ink">
          <TwitchIcon className="size-3.5 text-accent" /> {w.twitchLogin}
          {w.live && (
            <span className="rounded bg-danger/20 px-1.5 text-[10px] font-bold text-danger">{t('tw.watch.live')}</span>
          )}
        </div>
        <div className="truncate text-[11px] text-faint">
          {bot?.label ?? '-'} · {w.channelIds.length} salon(s)
          {w.live && w.lastViewers !== null && ` · ${t('tw.watch.viewers', { n: w.lastViewers })}`}
        </div>
        {w.live && w.lastTitle && <div className="truncate text-[11px] text-muted">{w.lastTitle}</div>}
        {w.lastError && <div className="truncate text-[11px] text-danger">{w.lastError}</div>}
      </div>
      <button className="btn-ghost !px-2 !py-1.5" title={t('tw.watch.test')} onClick={() => window.twitch.testWatch(w.id)}>
        <Send className="size-4 text-accent" />
      </button>
      <span title={w.enabled ? t('tw.watch.disable') : t('tw.watch.enable')}>
        <Toggle on={w.enabled} onChange={(v) => window.twitch.toggleWatch(w.id, v)} />
      </span>
      <button className="btn-ghost !px-2 !py-1.5" onClick={onEdit} title={t('tw.watch.title')}>
        <Pencil className="size-4" />
      </button>
      <button
        className="btn-ghost !px-2 !py-1.5 hover:!text-danger"
        title={t('tw.watch.remove')}
        onClick={() => window.twitch.removeWatch(w.id)}
      >
        <Trash2 className="size-4" />
      </button>
    </div>
  )
}

// ------------------------------------------------------------------ page
export function TwitchNotif(): ReactNode {
  const { t } = useApp()
  const [s, setS] = useState<TwState | null>(null)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<TwWatch | null>(null)
  const logRef = useRef<HTMLDivElement | null>(null)

  const refresh = (): void => {
    window.twitch.getState().then(setS)
  }
  useEffect(() => {
    refresh()
    const off = window.twitch.onEvent(setS)
    return off
  }, [])
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [s?.logs.length])

  if (!s) return null
  const ready = s.twitch.clientId && s.twitch.hasSecret && s.bots.length > 0

  return (
    <div className="space-y-6">
      <PageHeader icon={<TwitchIcon className="size-6" />} title={t('mod.twitch.name')} subtitle={t('mod.twitch.desc')} />

      <div className="panel flex items-start gap-3 p-4">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-ok" />
        <p className="text-[12.5px] leading-relaxed text-muted">{t('tw.clean')}</p>
      </div>
      {!s.encryptionOk && (
        <div className="panel border border-danger/30 p-4 text-[12.5px] text-danger">{t('tw.encWarn')}</div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <BotsCard s={s} refresh={refresh} />
        <TwitchAppCard s={s} refresh={refresh} />
      </div>

      {!ready ? (
        <Card>
          <p className="py-4 text-center text-[13px] text-faint">{t('tw.needSetup')}</p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <SectionTitle title={t('tw.watch.title')} />
              {!adding && !editing && (
                <button className="btn-quiet" onClick={() => setAdding(true)}>
                  <Plus className="size-4" /> {t('tw.watch.add')}
                </button>
              )}
            </div>

            {(adding || editing) && (
              <WatchForm
                s={s}
                edit={editing}
                onDone={() => {
                  setAdding(false)
                  setEditing(null)
                }}
              />
            )}

            {s.watches.length === 0 && !adding ? (
              <Card>
                <p className="py-6 text-center text-[13px] text-faint">{t('tw.watch.none')}</p>
              </Card>
            ) : (
              <div className="space-y-2">
                {s.watches.map((w) => (
                  <WatchRow key={w.id} w={w} s={s} onEdit={() => setEditing(w)} />
                ))}
              </div>
            )}

            <div className="flex items-center gap-3 pt-1">
              <label className="flex items-center gap-2 text-[12px] text-muted">
                {t('tw.interval')}
                <input
                  type="number"
                  min={30}
                  className="input !w-24"
                  defaultValue={s.checkIntervalSec}
                  onBlur={(e) => window.twitch.setPollInterval(Number(e.target.value))}
                />
              </label>
              <button className="btn-quiet" onClick={() => window.twitch.checkNow()}>
                <Bell className="size-4" /> {t('tw.checkNow')}
              </button>
            </div>
          </div>

          <ConsoleBox title={t('tw.console')} heightClass="h-[60vh]" scrollRef={logRef}>
            {s.logs.map((l, i) => (
              <div
                key={i}
                className={cx(
                  l.level === 'error'
                    ? 'text-danger'
                    : l.level === 'warn'
                      ? 'text-warn'
                      : l.level === 'love'
                        ? 'text-accent'
                        : l.level === 'ok'
                          ? 'text-ok'
                          : 'text-muted'
                )}
              >
                {l.watch ? `[${l.watch}] ` : ''}
                {l.text}
              </div>
            ))}
          </ConsoleBox>
        </div>
      )}
    </div>
  )
}
