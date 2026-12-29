import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Bot,
  DoorOpen,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  Users
} from 'lucide-react'
import { useApp } from '../lib/store'
import { botFirst, useFocusBot } from '../lib/focusBot'
import { HeldBots } from '../components/HeldBots'
import { cx } from '../lib/format'
import { Card, ConsoleBox, Field, PageHeader, SectionTitle, Toggle } from '../components/ui'
import {
  GR_DEFAULT_MESSAGES,
  type GrGuildChannels,
  type GrState,
  type GrWelcome
} from '@shared/greeter'

const LINK_COLOR: Record<GrState['bots'][number]['link'], string> = {
  live: 'bg-ok',
  connecting: 'bg-warn animate-pulse',
  offline: 'bg-faint'
}

// ------------------------------------------------------------------ bots card
function BotsCard({ s, refresh }: { s: GrState; refresh: () => void }): ReactNode {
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
      const r = await window.greeter.addBot(label, token)
      if (r.ok) {
        setLabel('')
        setToken('')
        setMsg(t('gr.bots.added'))
        refresh()
      } else {
        setMsg(t('gr.bots.invalid'))
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="space-y-4">
      <SectionTitle title={t('gr.bots.title')} hint={t('gr.bots.hint')} />
      {s.bots.length === 0 ? (
        <p className="text-[12.5px] text-faint">{t('gr.bots.none')}</p>
      ) : (
        <div className="space-y-2">
          {s.bots.map((b) => (
            <div key={b.id} className="panel flex items-center gap-3 p-2.5">
              {b.botAvatar ? (
                <img src={b.botAvatar} alt="" className="size-7 rounded-full" />
              ) : (
                <span className="grid size-7 place-items-center rounded-full bg-accent/15 text-accent">
                  <Bot className="size-4" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium text-ink">{b.label}</div>
                {b.botName && <div className="truncate text-[11px] text-faint">@{b.botName}</div>}
              </div>
              <span
                className={cx('size-2.5 shrink-0 rounded-full', LINK_COLOR[b.link])}
                title={b.detail ?? b.link}
              />
              <button
                className="btn-ghost !px-2 !py-1.5 hover:!text-danger"
                title={t('gr.bots.remove')}
                onClick={() => window.greeter.removeBot(b.id).then(refresh)}
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2.5 border-t border-line/[0.06] pt-4">
        <Field label={t('gr.bots.label')}>
          <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Greeter" />
        </Field>
        <Field label={t('gr.bots.token')} hint={t('gr.bots.tokenHint')}>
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
            <Plus className="size-4" /> {t('gr.bots.add')}
          </button>
        </div>
      </div>
    </Card>
  )
}

// ----------------------------------------------------------------- welcome form
function WelcomeForm({
  preferred,
  s,
  edit,
  onDone
}: {
  preferred: string | null
  s: GrState
  edit: GrWelcome | null
  onDone: () => void
}): ReactNode {
  const { t } = useApp()
  const [botId, setBotId] = useState(edit?.botId ?? preferred ?? s.bots[0]?.id ?? '')
  const [guilds, setGuilds] = useState<GrGuildChannels[]>([])
  const [guildId, setGuildId] = useState(edit?.guildId ?? '')
  const [channelIds, setChannelIds] = useState<string[]>(edit?.channelIds ?? [])
  const [messages, setMessages] = useState((edit?.messages ?? GR_DEFAULT_MESSAGES).join('\n'))
  const [pingUser, setPingUser] = useState(edit?.pingUser ?? true)
  const [autoDelete, setAutoDelete] = useState(edit?.autoDeleteSec ?? 0)
  const [loading, setLoading] = useState(false)

  const loadGuilds = (id: string): void => {
    if (!id) return
    setLoading(true)
    window.greeter
      .listGuilds(id)
      .then(setGuilds)
      .catch(() => setGuilds([]))
      .finally(() => setLoading(false))
  }
  useEffect(() => {
    if (botId) loadGuilds(botId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const activeGuild = guilds.find((g) => g.guildId === guildId)
  const toggleChannel = (id: string): void =>
    setChannelIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const save = async (): Promise<void> => {
    const msgs = messages
      .split('\n')
      .map((m) => m.trim())
      .filter(Boolean)
    if (!botId || !guildId || channelIds.length === 0 || msgs.length === 0) return
    await window.greeter.saveWelcome({
      id: edit?.id,
      botId,
      guildId,
      guildName: activeGuild?.guildName ?? edit?.guildName ?? '',
      channelIds,
      messages: msgs,
      pingUser,
      autoDeleteSec: Math.max(0, Math.floor(autoDelete) || 0)
    })
    onDone()
  }

  return (
    <Card className="space-y-4">
      <SectionTitle title={edit ? t('gr.welcome.edit') : t('gr.welcome.add')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('gr.welcome.bot')}>
          <select
            className="input"
            value={botId}
            onChange={(e) => {
              setBotId(e.target.value)
              setGuildId('')
              setChannelIds([])
              loadGuilds(e.target.value)
            }}
          >
            {s.bots.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('gr.welcome.guild')}>
          <div className="flex gap-2">
            <select
              className="input"
              value={guildId}
              onChange={(e) => {
                setGuildId(e.target.value)
                setChannelIds([])
              }}
            >
              <option value="">{t('gr.welcome.pickGuild')}</option>
              {guilds.map((g) => (
                <option key={g.guildId} value={g.guildId}>
                  {g.guildName}
                </option>
              ))}
            </select>
            <button
              className="btn-quiet !px-2.5"
              onClick={() => loadGuilds(botId)}
              disabled={loading || !botId}
              title={t('gr.welcome.reload')}
            >
              <RefreshCw className={cx('size-4', loading && 'animate-spin')} />
            </button>
          </div>
        </Field>
      </div>

      {guildId && (
        <div>
          <div className="mb-2 text-[12.5px] font-medium text-ink">{t('gr.welcome.channels')}</div>
          {!activeGuild || activeGuild.channels.length === 0 ? (
            <p className="text-[11.5px] text-faint">{t('gr.welcome.noChannels')}</p>
          ) : (
            <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-line/[0.06] bg-black/20 p-3">
              {activeGuild.channels.map((c) => (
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
          )}
        </div>
      )}

      <Field label={t('gr.welcome.messages')} hint={t('gr.welcome.messagesHint')}>
        <textarea
          className="input min-h-[96px] resize-y font-mono text-[12px] leading-relaxed"
          value={messages}
          onChange={(e) => setMessages(e.target.value)}
          placeholder={GR_DEFAULT_MESSAGES.join('\n')}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('gr.welcome.autoDelete')} hint={t('gr.welcome.autoDeleteHint')}>
          <input
            type="number"
            min={0}
            className="input"
            value={autoDelete}
            onChange={(e) => setAutoDelete(Number(e.target.value))}
          />
        </Field>
        <div className="flex items-end justify-between pb-1.5">
          <span className="text-[12.5px] text-ink">{t('gr.welcome.ping')}</span>
          <Toggle on={pingUser} onChange={setPingUser} />
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <button className="btn-ghost" onClick={onDone}>
          {t('gr.welcome.cancel')}
        </button>
        <button
          className="btn-primary"
          disabled={!botId || !guildId || channelIds.length === 0 || !messages.trim()}
          onClick={save}
        >
          {t('gr.welcome.save')}
        </button>
      </div>
    </Card>
  )
}

// ----------------------------------------------------------------- welcome row
function WelcomeRow({ w, s, onEdit }: { w: GrWelcome; s: GrState; onEdit: () => void }): ReactNode {
  const { t } = useApp()
  const bot = s.bots.find((b) => b.id === w.botId)
  return (
    <div className="panel flex items-center gap-3 p-3">
      <span
        className={cx(
          'size-2.5 shrink-0 rounded-full',
          w.enabled ? (s.running ? 'bg-ok' : 'bg-warn') : 'bg-faint'
        )}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 truncate text-[13px] font-medium text-ink">
          <DoorOpen className="size-3.5 text-accent" /> {w.guildName || w.guildId}
        </div>
        <div className="truncate text-[11px] text-faint">
          {bot?.label ?? '-'} · {w.channelIds.length} salon(s) · {w.messages.length} message(s)
          {w.joinCount > 0 && ` · ${t('gr.welcome.joined', { n: w.joinCount })}`}
        </div>
        {w.lastJoinName && (
          <div className="truncate text-[11px] text-muted">
            {t('gr.welcome.last', { name: w.lastJoinName })}
          </div>
        )}
        {w.lastError && <div className="truncate text-[11px] text-danger">{w.lastError}</div>}
      </div>
      <button
        className="btn-ghost !px-2 !py-1.5"
        title={t('gr.welcome.test')}
        onClick={() => window.greeter.testWelcome(w.id)}
      >
        <Send className="size-4 text-accent" />
      </button>
      <span title={w.enabled ? t('gr.welcome.disable') : t('gr.welcome.enable')}>
        <Toggle on={w.enabled} onChange={(v) => window.greeter.toggleWelcome(w.id, v)} />
      </span>
      <button className="btn-ghost !px-2 !py-1.5" onClick={onEdit} title={t('gr.welcome.edit')}>
        <Pencil className="size-4" />
      </button>
      <button
        className="btn-ghost !px-2 !py-1.5 hover:!text-danger"
        title={t('gr.welcome.remove')}
        onClick={() => window.greeter.removeWelcome(w.id)}
      >
        <Trash2 className="size-4" />
      </button>
    </div>
  )
}

// ------------------------------------------------------------------ page
export function Greeter(): ReactNode {
  const { t } = useApp()
  const [s, setS] = useState<GrState | null>(null)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<GrWelcome | null>(null)
  const logRef = useRef<HTMLDivElement | null>(null)
  const focusBot = useFocusBot()

  const refresh = (): void => {
    window.greeter.getState().then(setS)
  }
  useEffect(() => {
    refresh()
    const off = window.greeter.onEvent(setS)
    return off
  }, [])
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [s?.logs.length])

  // Opened from a bot card: a bot with nothing here yet gets the form straight away.
  useEffect(() => {
    if (focusBot && s && !s.welcomes.some((x) => x.botId === focusBot)) setAdding(true)
  }, [focusBot, !s])

  if (!s) return null
  const ready = s.bots.length > 0

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<DoorOpen className="size-6" />}
        title={t('mod.greeter.name')}
        subtitle={t('mod.greeter.desc')}
      />

      <div className="panel flex items-start gap-3 p-4">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-ok" />
        <p className="text-[12.5px] leading-relaxed text-muted">{t('gr.clean')}</p>
      </div>
      {!s.encryptionOk && (
        <div className="panel border border-danger/30 p-4 text-[12.5px] text-danger">{t('gr.encWarn')}</div>
      )}

      <HeldBots module="greeter" />

      <BotsCard s={s} refresh={refresh} />

      {!ready ? (
        <Card>
          <p className="py-4 text-center text-[13px] text-faint">{t('gr.needSetup')}</p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <SectionTitle title={t('gr.welcome.title')} />
              <div className="flex items-center gap-2">
                {!adding && !editing && (
                  <button className="btn-quiet" onClick={() => setAdding(true)}>
                    <Plus className="size-4" /> {t('gr.welcome.add')}
                  </button>
                )}
                <button
                  className={s.running ? 'btn-ghost' : 'btn-primary'}
                  onClick={() => (s.running ? window.greeter.stop() : window.greeter.start())}
                >
                  {s.running ? (
                    <>
                      <Pause className="size-4" /> {t('gr.stop')}
                    </>
                  ) : (
                    <>
                      <Play className="size-4" /> {t('gr.start')}
                    </>
                  )}
                </button>
              </div>
            </div>

            {(adding || editing) && (
              <WelcomeForm
                preferred={focusBot}
                s={s}
                edit={editing}
                onDone={() => {
                  setAdding(false)
                  setEditing(null)
                }}
              />
            )}

            {s.welcomes.length === 0 && !adding ? (
              <Card>
                <p className="flex flex-col items-center gap-2 py-6 text-center text-[13px] text-faint">
                  <Users className="size-6 opacity-40" />
                  {t('gr.welcome.none')}
                </p>
              </Card>
            ) : (
              <div className="space-y-2">
                {botFirst(s.welcomes, focusBot).map((w) => (
                  <WelcomeRow key={w.id} w={w} s={s} onEdit={() => setEditing(w)} />
                ))}
              </div>
            )}
          </div>

          <ConsoleBox title={t('gr.console')} heightClass="h-[60vh]" scrollRef={logRef}>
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
                {l.guild ? `[${l.guild}] ` : ''}
                {l.text}
              </div>
            ))}
          </ConsoleBox>
        </div>
      )}
    </div>
  )
}
