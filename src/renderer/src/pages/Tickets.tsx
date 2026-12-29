import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Bot,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Ticket,
  Trash2
} from 'lucide-react'
import { useApp } from '../lib/store'
import { botFirst, useFocusBot } from '../lib/focusBot'
import { HeldBots } from '../components/HeldBots'
import { cx } from '../lib/format'
import { Card, ConsoleBox, Field, PageHeader, SectionTitle, Toggle } from '../components/ui'
import { TK_DEFAULTS, type TkGuildChannels, type TkPanel, type TkState } from '@shared/tickets'

const LINK_COLOR: Record<TkState['bots'][number]['link'], string> = {
  live: 'bg-ok',
  connecting: 'bg-warn animate-pulse',
  offline: 'bg-faint'
}

// ------------------------------------------------------------------ bots card
function BotsCard({ s, refresh }: { s: TkState; refresh: () => void }): ReactNode {
  const [label, setLabel] = useState('')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const { t } = useApp()

  const add = async (): Promise<void> => {
    if (!token.trim()) return
    setBusy(true)
    setMsg(null)
    try {
      const r = await window.tickets.addBot(label, token)
      if (r.ok) {
        setLabel('')
        setToken('')
        setMsg(t('tk.botAdded'))
        refresh()
      } else {
        setMsg(t('tk.badToken'))
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="space-y-4">
      <SectionTitle title="Bots" hint={t('tk.botsHint')} />
      {s.bots.length === 0 ? (
        <p className="text-[12.5px] text-faint">{t('tk.noBot')}</p>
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
              <span className={cx('size-2.5 shrink-0 rounded-full', LINK_COLOR[b.link])} title={b.detail ?? b.link} />
              <button
                className="btn-ghost !px-2 !py-1.5 hover:!text-danger"
                title={t('tk.remove')}
                onClick={() => window.tickets.removeBot(b.id).then(refresh)}
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2.5 border-t border-line/[0.06] pt-4">
        <Field label={t('tk.name')}>
          <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Support" />
        </Field>
        <Field label={t('tk.botToken')} hint={t('tk.botTokenHint')}>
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
            <Plus className="size-4" /> {t('tk.add')}
          </button>
        </div>
      </div>
    </Card>
  )
}

// ------------------------------------------------------------------ panel form
function PanelForm({ preferred, s, edit, onDone }: { preferred: string | null; s: TkState; edit: TkPanel | null; onDone: () => void }): ReactNode {
  const [botId, setBotId] = useState(edit?.botId ?? preferred ?? s.bots[0]?.id ?? '')
  const [guilds, setGuilds] = useState<TkGuildChannels[]>([])
  const [guildId, setGuildId] = useState(edit?.guildId ?? '')
  const [panelChannelId, setPanelChannelId] = useState(edit?.panelChannelId ?? '')
  const [categoryId, setCategoryId] = useState(edit?.categoryId ?? '')
  const [supportRoleId, setSupportRoleId] = useState(edit?.supportRoleId ?? '')
  const [buttonLabel, setButtonLabel] = useState(edit?.buttonLabel ?? TK_DEFAULTS.buttonLabel)
  const [panelTitle, setPanelTitle] = useState(edit?.panelTitle ?? TK_DEFAULTS.panelTitle)
  const [panelMessage, setPanelMessage] = useState(edit?.panelMessage ?? TK_DEFAULTS.panelMessage)
  const [ticketMessage, setTicketMessage] = useState(edit?.ticketMessage ?? TK_DEFAULTS.ticketMessage)
  const [loading, setLoading] = useState(false)

  const loadGuilds = (id: string): void => {
    if (!id) return
    setLoading(true)
    window.tickets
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
  const textChannels = activeGuild?.channels.filter((c) => c.type === 0 || c.type === 5) ?? []
  const categories = activeGuild?.channels.filter((c) => c.type === 4) ?? []

  const save = async (): Promise<void> => {
    if (!botId || !guildId || !panelChannelId) return
    await window.tickets.savePanel({
      id: edit?.id,
      botId,
      guildId,
      guildName: activeGuild?.guildName ?? edit?.guildName ?? '',
      panelChannelId,
      categoryId: categoryId || null,
      supportRoleId: supportRoleId || null,
      buttonLabel,
      panelTitle,
      panelMessage,
      ticketMessage
    })
    onDone()
  }

  return (
    <Card className="space-y-4">
      <SectionTitle title={edit ? 'Modifier le panneau' : 'Nouveau panneau'} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Bot">
          <select
            className="input"
            value={botId}
            onChange={(e) => {
              setBotId(e.target.value)
              setGuildId('')
              setPanelChannelId('')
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
        <Field label="Serveur">
          <div className="flex gap-2">
            <select
              className="input"
              value={guildId}
              onChange={(e) => {
                setGuildId(e.target.value)
                setPanelChannelId('')
                setCategoryId('')
                setSupportRoleId('')
              }}
            >
              <option value="">- choisir -</option>
              {guilds.map((g) => (
                <option key={g.guildId} value={g.guildId}>
                  {g.guildName}
                </option>
              ))}
            </select>
            <button className="btn-quiet !px-2.5" onClick={() => loadGuilds(botId)} disabled={loading || !botId} title="Recharger">
              <RefreshCw className={cx('size-4', loading && 'animate-spin')} />
            </button>
          </div>
        </Field>
      </div>

      {guildId && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Salon du panneau">
              <select className="input" value={panelChannelId} onChange={(e) => setPanelChannelId(e.target.value)}>
                <option value="">- salon -</option>
                {textChannels.map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Catégorie des tickets (option)">
              <select className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">- aucune -</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Rôle staff (option)">
              <select className="input" value={supportRoleId} onChange={(e) => setSupportRoleId(e.target.value)}>
                <option value="">- aucun -</option>
                {(activeGuild?.roles ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    @{r.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Titre du panneau">
              <input className="input" value={panelTitle} onChange={(e) => setPanelTitle(e.target.value)} />
            </Field>
            <Field label="Texte du bouton">
              <input className="input" value={buttonLabel} onChange={(e) => setButtonLabel(e.target.value)} />
            </Field>
          </div>

          <Field label="Message du panneau">
            <textarea
              className="input min-h-[60px] resize-y"
              value={panelMessage}
              onChange={(e) => setPanelMessage(e.target.value)}
            />
          </Field>
          <Field label="Message d'accueil du ticket" hint="Placeholders : {mention} {user}">
            <textarea
              className="input min-h-[60px] resize-y"
              value={ticketMessage}
              onChange={(e) => setTicketMessage(e.target.value)}
            />
          </Field>
        </>
      )}

      <div className="flex justify-end gap-2">
        <button className="btn-ghost" onClick={onDone}>
          Annuler
        </button>
        <button className="btn-primary" disabled={!botId || !guildId || !panelChannelId} onClick={save}>
          Enregistrer
        </button>
      </div>
    </Card>
  )
}

// ------------------------------------------------------------------ panel row
function PanelRow({ p, s, onEdit }: { p: TkPanel; s: TkState; onEdit: () => void }): ReactNode {
  const [posting, setPosting] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const bot = s.bots.find((b) => b.id === p.botId)
  const openCount = s.open.filter((o) => o.panelId === p.id).length

  const post = async (): Promise<void> => {
    setPosting(true)
    const r = await window.tickets.postPanel(p.id)
    setPosting(false)
    setMsg(r.ok ? 'Panneau publié ♡' : r.error ?? 'Échec')
  }

  return (
    <div className="panel flex items-center gap-3 p-3">
      <span className={cx('size-2.5 shrink-0 rounded-full', p.enabled ? (s.running ? 'bg-ok' : 'bg-warn') : 'bg-faint')} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 truncate text-[13px] font-medium text-ink">
          <Ticket className="size-3.5 text-accent" /> {p.guildName || p.guildId}
        </div>
        <div className="truncate text-[11px] text-faint">
          {bot?.label ?? '-'} · {p.openedCount} ouvert(s) au total · {openCount} actif(s)
        </div>
        {p.lastOpenedName && <div className="truncate text-[11px] text-muted">dernier : {p.lastOpenedName}</div>}
        {msg && <div className="truncate text-[11px] text-muted">{msg}</div>}
        {p.lastError && <div className="truncate text-[11px] text-danger">{p.lastError}</div>}
      </div>
      <button className="btn-ghost !px-2 !py-1.5" title="Publier le panneau" disabled={posting} onClick={() => void post()}>
        <Send className="size-4 text-accent" />
      </button>
      <span title={p.enabled ? 'Désactiver' : 'Activer'}>
        <Toggle on={p.enabled} onChange={(v) => window.tickets.togglePanel(p.id, v)} />
      </span>
      <button className="btn-ghost !px-2 !py-1.5" onClick={onEdit} title="Modifier">
        <Pencil className="size-4" />
      </button>
      <button
        className="btn-ghost !px-2 !py-1.5 hover:!text-danger"
        title="Supprimer"
        onClick={() => window.tickets.removePanel(p.id)}
      >
        <Trash2 className="size-4" />
      </button>
    </div>
  )
}

// ------------------------------------------------------------------ page
export function Tickets(): ReactNode {
  const {
    t,
    settings: { lang }
  } = useApp()
  const [s, setS] = useState<TkState | null>(null)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<TkPanel | null>(null)
  const logRef = useRef<HTMLDivElement | null>(null)
  const focusBot = useFocusBot()

  const refresh = (): void => {
    window.tickets.getState().then(setS)
  }
  useEffect(() => {
    refresh()
    const off = window.tickets.onEvent(setS)
    return off
  }, [])
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [s?.logs.length])

  // Opened from a bot card: a bot with nothing here yet gets the form straight away.
  useEffect(() => {
    if (focusBot && s && !s.panels.some((x) => x.botId === focusBot)) setAdding(true)
  }, [focusBot, !s])

  if (!s) return null
  const ready = s.bots.length > 0

  return (
    <div className="space-y-6">
      <PageHeader icon={<Ticket className="size-6" />} title={t('mod.tickets.name')} subtitle={t('mod.tickets.desc')} />

      <div className="panel flex items-start gap-3 p-4">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-ok" />
        <p className="text-[12.5px] leading-relaxed text-muted">
          {t('tk.intro')}
        </p>
      </div>
      {!s.encryptionOk && (
        <div className="panel border border-danger/30 p-4 text-[12.5px] text-danger">
          {t('tk.noCrypto')}
        </div>
      )}

      <HeldBots module="tickets" />

      <BotsCard s={s} refresh={refresh} />

      {!ready ? (
        <Card>
          <p className="py-4 text-center text-[13px] text-faint">{t('tk.needBot')}</p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <SectionTitle title={t('tk.panels')} />
              <div className="flex items-center gap-2">
                {!adding && !editing && (
                  <button className="btn-quiet" onClick={() => setAdding(true)}>
                    <Plus className="size-4" /> {t('tk.add')}
                  </button>
                )}
                <button
                  className={s.running ? 'btn-ghost' : 'btn-primary'}
                  onClick={() => (s.running ? window.tickets.stop() : window.tickets.start())}
                >
                  {s.running ? (
                    <>
                      <Pause className="size-4" /> {t('tk.stop')}
                    </>
                  ) : (
                    <>
                      <Play className="size-4" /> {t('tk.start')}
                    </>
                  )}
                </button>
              </div>
            </div>

            {(adding || editing) && (
              <PanelForm
                preferred={focusBot}
                s={s}
                edit={editing}
                onDone={() => {
                  setAdding(false)
                  setEditing(null)
                }}
              />
            )}

            {s.panels.length === 0 && !adding ? (
              <Card>
                <p className="flex flex-col items-center gap-2 py-6 text-center text-[13px] text-faint">
                  <Ticket className="size-6 opacity-40" />
                  {t('tk.noPanel')}
                </p>
              </Card>
            ) : (
              <div className="space-y-2">
                {botFirst(s.panels, focusBot).map((p) => (
                  <PanelRow key={p.id} p={p} s={s} onEdit={() => setEditing(p)} />
                ))}
              </div>
            )}

            {s.open.length > 0 && (
              <div className="space-y-2 pt-2">
                <SectionTitle title={t('tk.open', { n: s.open.length })} />
                {s.open.map((o) => (
                  <div key={o.channelId} className="panel flex items-center gap-3 p-2.5">
                    <Ticket className="size-4 text-accent" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] text-ink">{o.username}</div>
                      <div className="truncate text-[11px] text-faint">
                        {new Date(o.openedAt).toLocaleString(lang)}
                      </div>
                    </div>
                    <button
                      className="btn-ghost !px-2 !py-1.5 hover:!text-danger"
                      title={t('tk.close')}
                      onClick={() => window.tickets.closeTicket(o.channelId)}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <ConsoleBox title={t('tk.log')} heightClass="h-[60vh]" scrollRef={logRef}>
            {s.logs.map((l, i) => (
              <div
                key={i}
                className={cx(
                  l.level === 'error'
                    ? 'text-danger'
                    : l.level === 'warn'
                      ? 'text-warn'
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
