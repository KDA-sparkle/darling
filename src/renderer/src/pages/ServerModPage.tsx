import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ShieldCheck, Power, Plus, Trash2, AlertTriangle, ChevronDown, Hash, Terminal, Send, Search } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, ConsoleBox, Field, PageHeader, SectionTitle, Toggle, EmptyState } from '../components/ui'
import type { SvmGuardLevel, SvmGuild, SvmGuildConfig, SvmOption, SvmRaidAction, SvmState } from '@shared/servermod'
import { SVM_COMMAND_GROUPS, SVM_DEFAULT_CONFIG, SVM_RAID_FNS } from '@shared/servermod'

// Strip accents + lower-case, so the command search matches with or without
// diacritics ("moderation" finds "Modération").
const norm = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

const EMPTY: SvmState = {
  running: false,
  encryptionOk: true,
  bots: [],
  currentBotId: null,
  guilds: [],
  configs: [],
  logs: []
}

// Toggle one id in/out of an id array.
const toggleIn = (arr: string[], id: string): string[] => (arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id])

// A small number input with clamp, used all over the per-guild config.
function NumIn({ value, min, max, step, onChange, w = 'w-16' }: { value: number; min: number; max?: number; step?: number; onChange: (n: number) => void; w?: string }): ReactNode {
  return (
    <input
      className={cx('input h-7 py-0 text-[11px]', w)}
      type="number"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => {
        let n = Number(e.target.value)
        if (!Number.isFinite(n)) n = min
        n = Math.max(min, max != null ? Math.min(max, n) : n)
        onChange(n)
      }}
    />
  )
}

// A chip multi-picker over role/channel options.
function MultiPick({ options, selected, onToggle, kind }: { options: SvmOption[] | null; selected: string[]; onToggle: (id: string) => void; kind: 'role' | 'channel' }): ReactNode {
  if (options === null) return <span className="text-[11px] text-faint">…</span>
  if (options.length === 0) return <span className="text-[11px] text-faint">-</span>
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = selected.includes(o.id)
        return (
          <button
            key={o.id}
            onClick={() => onToggle(o.id)}
            className={cx('rounded-md border px-2 py-1 text-[11px] font-medium transition', on ? 'border-accent/60 bg-accent/15 text-ink' : 'border-line/10 text-muted hover:border-line/25')}
          >
            {kind === 'channel' ? '#' : ''}
            {o.name}
          </button>
        )
      })}
    </div>
  )
}

// A free-text editor for a list of raw IDs (members/roles not always in the
// option lists), stored as a string[]; commits the split list on blur.
function IdListField({ label, hint, value, onCommit, ph }: { label: string; hint?: string; value: string[]; onCommit: (ids: string[]) => void; ph?: string }): ReactNode {
  const [text, setText] = useState(value.join(', '))
  useEffect(() => setText(value.join(', ')), [value])
  return (
    <Field label={label} hint={hint}>
      <input
        className="input font-mono text-[11px]"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => onCommit(text.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean))}
        placeholder={ph ?? '123…, 456…'}
      />
    </Field>
  )
}

// A single channel <select> bound to a config key.
function ChannelSelect({ channels, value, onChange, none }: { channels: SvmOption[] | null; value: string | null; onChange: (id: string | null) => void; none: string }): ReactNode {
  return (
    <select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{none}</option>
      {(channels ?? []).map((c) => (
        <option key={c.id} value={c.id}>
          #{c.name}
        </option>
      ))}
    </select>
  )
}

const SECTION = 'space-y-3 rounded-lg border border-line/10 bg-white/[0.02] p-3'
const SECTION_TITLE = 'text-[11px] font-semibold uppercase tracking-[0.1em] text-faint'

function BotsCard({ s, refresh }: { s: SvmState; refresh: () => void }): ReactNode {
  const { t } = useApp()
  const [label, setLabel] = useState('')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)

  const add = async (): Promise<void> => {
    if (!token.trim()) return
    setBusy(true)
    try {
      const r = await window.servermod.addBot(label.trim(), token.trim())
      if (!r.ok) alert(t('svm.err', { msg: r.error ?? '' }))
      else {
        setLabel('')
        setToken('')
      }
      refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="space-y-4">
      <SectionTitle title={t('svm.bots.title')} hint={t('svm.bots.hint')} />
      {s.bots.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {s.bots.map((b) => {
            const shown = b.id === s.currentBotId
            return (
              <div
                key={b.id}
                className={cx('flex items-center gap-2 rounded-lg border px-2.5 py-1.5', shown ? 'border-accent/60 bg-accent/10' : 'border-line/10', !b.enabled && 'opacity-60')}
              >
                <button onClick={() => window.servermod.setBot(b.id).then(refresh)} className="flex items-center gap-1.5 text-[12px] font-medium text-ink">
                  <span className={cx('size-2 rounded-full', b.link === 'live' ? 'bg-ok' : b.link === 'connecting' ? 'bg-amber-400' : b.link === 'error' ? 'bg-rose-500' : 'bg-line/30')} />
                  {b.botName || b.label}
                  <span className="text-faint">· {b.guildCount}</span>
                </button>
                <Toggle on={b.enabled} onChange={(v) => window.servermod.setBotEnabled(b.id, v).then(refresh)} />
                <button onClick={() => window.servermod.removeBot(b.id).then(refresh)} className="text-faint transition hover:text-rose-400" title={t('svm.bots.remove')}>
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            )
          })}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-[1fr_2fr]">
        <Field label={t('svm.bots.label')}>
          <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Mod Bot" />
        </Field>
        <Field label={t('svm.bots.token')} hint={t('svm.bots.tokenHint')}>
          <input className="input font-mono" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Bot token" />
        </Field>
      </div>
      <button className="btn btn-primary w-fit gap-1.5" disabled={busy || !token.trim()} onClick={add}>
        <Plus className="size-4" /> {t('svm.bots.add')}
      </button>
    </Card>
  )
}

// The dashboard command console: run ANY bot command from the app, in a chosen
// channel, as the owner. Feeds the exact same handler the bot uses in Discord,
// so every one of the ~180 commands is reachable here with no per-command UI.
function ConsoleRunner({
  botId,
  guildId,
  channels,
  prefix,
  running,
  L
}: {
  botId: string
  guildId: string
  channels: SvmOption[] | null
  prefix: string
  running: boolean
  L: (f: string, e: string) => string
}): ReactNode {
  const [channelId, setChannelId] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null)
  const [refOpen, setRefOpen] = useState(false)
  const [q, setQ] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!channelId && channels && channels.length) setChannelId(channels[0].id)
  }, [channels, channelId])

  // Filter the grouped reference by accent-insensitive query (name or command).
  const groups = useMemo(() => {
    const needle = norm(q.trim())
    if (!needle) return SVM_COMMAND_GROUPS
    return SVM_COMMAND_GROUPS.map((g) => ({
      title: g.title,
      commands: g.commands.filter((c) => norm(c).includes(needle) || norm(g.title).includes(needle))
    })).filter((g) => g.commands.length)
  }, [q])

  const run = async (): Promise<void> => {
    const cmd = text.trim()
    if (!cmd || busy) return
    if (!channelId) {
      setResult({ ok: false, msg: L('Choisis un salon.', 'Pick a channel.') })
      return
    }
    setBusy(true)
    setResult(null)
    try {
      const r = await window.servermod.runCommand(botId, guildId, channelId, cmd)
      setResult(
        r.ok
          ? { ok: true, msg: L('Commande exécutée dans le salon.', 'Command ran in the channel.') }
          : { ok: false, msg: r.error ?? L('Échec.', 'Failed.') }
      )
      if (r.ok) setText('')
    } catch (e) {
      setResult({ ok: false, msg: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }

  const pick = (c: string): void => {
    // Insert the command stem, dropping the <…>/[…] placeholders, ready to fill.
    const stem = c.replace(/\s*[<[].*$/, '').trim()
    setText(stem)
    setRefOpen(false)
    inputRef.current?.focus()
  }

  return (
    <div className={SECTION}>
      <div className="flex items-center gap-2">
        <Terminal className="size-3.5 text-faint" />
        <div className={SECTION_TITLE}>{L('Console de commandes', 'Command console')}</div>
      </div>
      <p className="text-[11px] text-faint">
        {L(
          'Lance n’importe quelle commande du bot depuis l’app, dans le salon choisi, avec les droits du propriétaire.',
          'Run any bot command from the app, in the chosen channel, with owner rights.'
        )}
      </p>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,180px)_1fr_auto]">
        <select className="input" value={channelId} onChange={(e) => setChannelId(e.target.value)}>
          <option value="">{L('Salon…', 'Channel…')}</option>
          {(channels ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              #{c.name}
            </option>
          ))}
        </select>
        <div className="flex items-stretch overflow-hidden rounded-md border border-line/10 bg-black/20">
          <span className="flex items-center px-2 font-mono text-[12px] text-faint">{prefix}</span>
          <input
            ref={inputRef}
            className="min-w-0 flex-1 bg-transparent px-1 py-1.5 font-mono text-[12px] text-ink outline-none"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void run()
            }}
            placeholder={L('ban @membre spam…', 'ban @member spam…')}
            list="svm-cmd-list"
          />
        </div>
        <button className="btn btn-primary gap-1.5" onClick={() => void run()} disabled={busy || !running}>
          <Send className="size-4" /> {L('Lancer', 'Run')}
        </button>
      </div>
      <datalist id="svm-cmd-list">
        {SVM_COMMAND_GROUPS.flatMap((g) => g.commands).map((c) => {
          const stem = c.replace(/\s*[<[].*$/, '').trim()
          return <option key={c} value={stem} />
        })}
      </datalist>
      {!running && <p className="text-[11px] text-amber-300/80">{L('Démarre la Gestion pour lancer des commandes.', 'Start the Server Manager to run commands.')}</p>}
      {result && <p className={cx('text-[11px]', result.ok ? 'text-ok' : 'text-rose-400')}>{result.msg}</p>}

      <button onClick={() => setRefOpen((v) => !v)} className="flex items-center gap-1.5 text-[11px] text-muted transition hover:text-ink">
        <ChevronDown className={cx('size-3.5 transition', refOpen && 'rotate-180')} />
        {L('Toutes les commandes', 'All commands')}
      </button>
      {refOpen && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 rounded-md border border-line/10 bg-black/20 px-2">
            <Search className="size-3.5 text-faint" />
            <input className="min-w-0 flex-1 bg-transparent py-1.5 text-[12px] text-ink outline-none" value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('Rechercher une commande…', 'Search a command…')} />
          </div>
          <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
            {groups.map((g) => (
              <div key={g.title} className="space-y-1">
                <div className={SECTION_TITLE}>{g.title}</div>
                <div className="flex flex-wrap gap-1.5">
                  {g.commands.map((c) => (
                    <button
                      key={c}
                      onClick={() => pick(c)}
                      title={L('Insérer', 'Insert')}
                      className="rounded-md border border-line/10 px-2 py-1 font-mono text-[11px] text-muted transition hover:border-accent/50 hover:text-ink"
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {groups.length === 0 && <p className="text-[11px] text-faint">{L('Aucune commande.', 'No command.')}</p>}
          </div>
        </div>
      )}
    </div>
  )
}

const RAID_ACTIONS: SvmRaidAction[] = ['derank', 'kick', 'ban']

function GuildCard({ botId, guild, cfg, refresh, running }: { botId: string; guild: SvmGuild; cfg: SvmGuildConfig; refresh: () => void; running: boolean }): ReactNode {
  const { t, settings } = useApp()
  const fr = settings.lang === 'fr'
  const L = (f: string, e: string): string => (fr ? f : e)
  const [open, setOpen] = useState(false)
  const [roles, setRoles] = useState<SvmOption[] | null>(null)
  const [channels, setChannels] = useState<SvmOption[] | null>(null)
  const [bw, setBw] = useState(cfg.badwords.join(', '))

  useEffect(() => {
    if (!open || roles) return
    void window.servermod.listRoles(botId, guild.id).then(setRoles)
    void window.servermod.listChannels(botId, guild.id).then(setChannels)
  }, [open, roles, botId, guild.id])

  const patch = (p: Partial<SvmGuildConfig>): void => void window.servermod.setGuildConfig(botId, guild.id, p).then(refresh)
  const none = t('svm.cfg.none')

  // --- strike/punish ladder helpers ---
  const setTier = (i: number, p: Partial<SvmGuildConfig['punishments'][number]>): void =>
    patch({ punishments: cfg.punishments.map((x, idx) => (idx === i ? { ...x, ...p } : x)) })
  const addTier = (): void => {
    const last = cfg.punishments[cfg.punishments.length - 1]
    patch({ punishments: [...cfg.punishments, { strikes: (last?.strikes ?? 0) + 2, action: 'mute', durationMs: 10 * 60_000 }] })
  }
  const delTier = (i: number): void => patch({ punishments: cfg.punishments.filter((_, idx) => idx !== i) })

  return (
    <div className="rounded-xl border border-line/10 bg-black/10">
      <div className="flex items-center gap-3 px-3.5 py-2.5">
        <span className={cx('size-2 shrink-0 rounded-full', cfg.enabled ? 'bg-ok' : 'bg-line/30')} />
        <button onClick={() => setOpen((v) => !v)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <span className="truncate text-[13px] font-medium text-ink">{guild.name}</span>
          {guild.memberCount != null && <span className="text-[11px] text-faint">{guild.memberCount}</span>}
          <ChevronDown className={cx('size-4 shrink-0 text-faint transition', open && 'rotate-180')} />
        </button>
        <Toggle on={cfg.enabled} onChange={(v) => patch({ enabled: v })} />
      </div>
      {open && (
        <div className="space-y-4 border-t border-line/10 px-3.5 py-3">
          {/* General */}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('svm.cfg.prefix')}>
              <input className="input w-24 font-mono" value={cfg.prefix} maxLength={5} onChange={(e) => patch({ prefix: e.target.value || '+' })} />
            </Field>
            <Field label={t('svm.cfg.clearLimit')}>
              <NumIn value={cfg.clearLimit} min={1} max={1000} w="w-28" onChange={(n) => patch({ clearLimit: n })} />
            </Field>
          </div>

          <div className="flex items-center gap-2">
            <Toggle on={cfg.useTimeout} onChange={(v) => patch({ useTimeout: v })} />
            <span className="text-[12px] text-muted">{t('svm.cfg.timeout')}</span>
          </div>
          {!cfg.useTimeout && (
            <Field label={t('svm.cfg.muteRole')}>
              <select className="input" value={cfg.muteRoleId ?? ''} onChange={(e) => patch({ muteRoleId: e.target.value || null })}>
                <option value="">{none}</option>
                {(roles ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </Field>
          )}

          <Field label={t('svm.cfg.logChannel')}>
            <ChannelSelect channels={channels} value={cfg.logChannelId} none={none} onChange={(id) => patch({ logChannelId: id })} />
          </Field>

          <Field label={t('svm.cfg.modRoles')} hint={t('svm.cfg.modRolesHint')}>
            <MultiPick options={roles} selected={cfg.modRoleIds} kind="role" onToggle={(id) => patch({ modRoleIds: toggleIn(cfg.modRoleIds, id) })} />
          </Field>

          {/* Automod */}
          <div className={SECTION}>
            <div className={SECTION_TITLE}>{t('svm.cfg.automod')}</div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] text-muted">{t('svm.cfg.antispam')}</span>
              <div className="flex items-center gap-1.5">
                {cfg.antispam && (
                  <>
                    <NumIn value={cfg.antispamCount} min={2} w="w-14" onChange={(n) => patch({ antispamCount: n })} />
                    <span className="text-[11px] text-faint">/</span>
                    <NumIn value={cfg.antispamWindow} min={1} w="w-14" onChange={(n) => patch({ antispamWindow: n })} />
                    <span className="text-[11px] text-faint">s</span>
                  </>
                )}
                <Toggle on={cfg.antispam} onChange={(v) => patch({ antispam: v })} />
              </div>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-muted">{t('svm.cfg.antilink')}</span>
              <div className="flex items-center gap-2">
                {cfg.antilink && (
                  <select className="input h-7 w-24 py-0 text-[11px]" value={cfg.antilinkMode} onChange={(e) => patch({ antilinkMode: e.target.value as 'invite' | 'all' })}>
                    <option value="invite">invite</option>
                    <option value="all">all</option>
                  </select>
                )}
                <Toggle on={cfg.antilink} onChange={(v) => patch({ antilink: v })} />
              </div>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-muted">{t('svm.cfg.antimassmention')}</span>
              <div className="flex items-center gap-2">
                {cfg.antimassmention && <NumIn value={cfg.antimassmentionCount} min={2} onChange={(n) => patch({ antimassmentionCount: n })} />}
                <Toggle on={cfg.antimassmention} onChange={(v) => patch({ antimassmention: v })} />
              </div>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-muted">{t('svm.cfg.antibadword')}</span>
              <Toggle on={cfg.antibadword} onChange={(v) => patch({ antibadword: v })} />
            </div>
            {cfg.antibadword && (
              <Field label={t('svm.cfg.badwords')} hint={t('svm.cfg.badwordsHint')}>
                <input
                  className="input"
                  value={bw}
                  onChange={(e) => setBw(e.target.value)}
                  onBlur={() => patch({ badwords: bw.split(',').map((w) => w.trim().toLowerCase()).filter(Boolean) })}
                  placeholder="mot1, mot2, …"
                />
              </Field>
            )}
          </div>

          {/* Strikes -> punishments */}
          <div className={SECTION}>
            <div className={SECTION_TITLE}>{L('Sanctions progressives', 'Strikes & punishments')}</div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="flex items-center gap-1.5">
                <span className="text-[12px] text-muted">{L('Fenêtre', 'Window')}</span>
                <NumIn value={cfg.strikeWindow} min={10} w="w-20" onChange={(n) => patch({ strikeWindow: n })} />
                <span className="text-[11px] text-faint">s</span>
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-[11px] text-faint">{L('Poids d’un avertissement par type', 'Strike weight per violation')}</div>
              <div className="flex flex-wrap gap-3">
                {(['spam', 'link', 'mention', 'badword'] as const).map((k) => (
                  <label key={k} className="flex items-center gap-1.5">
                    <span className="text-[11px] text-muted">{k}</span>
                    <NumIn value={cfg.strikeWeights[k]} min={0} max={10} w="w-12" onChange={(n) => patch({ strikeWeights: { ...cfg.strikeWeights, [k]: n } })} />
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="text-[11px] text-faint">{L('Paliers : à N avertissements, appliquer…', 'Ladder: at N strikes, apply…')}</div>
              {cfg.punishments.length === 0 && <div className="text-[11px] text-faint">-</div>}
              {cfg.punishments.map((p, i) => (
                <div key={i} className="flex flex-wrap items-center gap-1.5">
                  <NumIn value={p.strikes} min={1} w="w-14" onChange={(n) => setTier(i, { strikes: n })} />
                  <span className="text-[11px] text-faint">→</span>
                  <select className="input h-7 w-24 py-0 text-[11px]" value={p.action} onChange={(e) => setTier(i, { action: e.target.value as 'mute' | 'kick' | 'ban' })}>
                    <option value="mute">mute</option>
                    <option value="kick">kick</option>
                    <option value="ban">ban</option>
                  </select>
                  {p.action !== 'kick' && (
                    <span className="flex items-center gap-1">
                      <NumIn
                        value={p.durationMs ? Math.round(p.durationMs / 60_000) : 0}
                        min={0}
                        w="w-16"
                        onChange={(mins) => setTier(i, { durationMs: mins > 0 ? mins * 60_000 : null })}
                      />
                      <span className="text-[11px] text-faint">{L('min (0 = perm.)', 'min (0 = perm.)')}</span>
                    </span>
                  )}
                  <button onClick={() => delTier(i)} className="text-faint transition hover:text-rose-400" title={t('svm.bots.remove')}>
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              ))}
              <button onClick={addTier} className="btn-quiet w-fit gap-1 text-[11px]">
                <Plus className="size-3.5" /> {L('Ajouter un palier', 'Add a tier')}
              </button>
            </div>
          </div>

          {/* Antiraid */}
          <div className={SECTION}>
            <div className={SECTION_TITLE}>{t('svm.cfg.antiraid')}</div>

            <div className="flex items-center justify-between">
              <span className="text-[12px] text-muted">{t('svm.cfg.antitoken')}</span>
              <div className="flex items-center gap-2">
                <NumIn value={cfg.antitokenCount} min={1} w="w-14" onChange={(n) => patch({ antitokenCount: n })} />
                <span className="text-[11px] text-faint">/</span>
                <NumIn value={cfg.antitokenWindow} min={1} w="w-14" onChange={(n) => patch({ antitokenWindow: n })} />
                <span className="text-[11px] text-faint">s</span>
                <select
                  className="input h-7 w-20 py-0 text-[11px]"
                  value={cfg.antitokenLock ? 'lock' : cfg.antitoken ? 'on' : 'off'}
                  onChange={(e) => patch({ antitoken: e.target.value !== 'off', antitokenLock: e.target.value === 'lock' })}
                >
                  <option value="off">off</option>
                  <option value="on">on</option>
                  <option value="lock">lock</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[12px] text-muted">{t('svm.cfg.creationLimit')}</span>
              <div className="flex items-center gap-2">
                <NumIn
                  value={cfg.creationLimitMs ? Math.round(cfg.creationLimitMs / 86_400_000) : 0}
                  min={0}
                  onChange={(days) => patch({ creationLimitMs: days > 0 ? days * 86_400_000 : null })}
                />
                <span className="text-[11px] text-faint">{t('svm.cfg.days')}</span>
              </div>
            </div>

            {/* Each protection: level + punishment, with inline rate for the counted ones. */}
            <div className="space-y-2">
              {SVM_RAID_FNS.map((fn) => {
                const counted = fn === 'antiban' || fn === 'antieveryone' || fn === 'antideco'
                return (
                  <div key={fn} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12px] text-muted">{t(`svm.raid.${fn}`)}</span>
                    <div className="flex items-center gap-1.5">
                      {counted && cfg.raid[fn] !== 'off' && (
                        <>
                          <NumIn
                            value={fn === 'antiban' ? cfg.antibanCount : fn === 'antieveryone' ? cfg.antieveryoneCount : cfg.antidecoCount}
                            min={1}
                            w="w-12"
                            onChange={(n) => patch(fn === 'antiban' ? { antibanCount: n } : fn === 'antieveryone' ? { antieveryoneCount: n } : { antidecoCount: n })}
                          />
                          <span className="text-[10px] text-faint">/</span>
                          <NumIn
                            value={fn === 'antiban' ? cfg.antibanWindow : fn === 'antieveryone' ? cfg.antieveryoneWindow : cfg.antidecoWindow}
                            min={1}
                            w="w-14"
                            onChange={(n) => patch(fn === 'antiban' ? { antibanWindow: n } : fn === 'antieveryone' ? { antieveryoneWindow: n } : { antidecoWindow: n })}
                          />
                          <span className="text-[10px] text-faint">s</span>
                        </>
                      )}
                      {cfg.raid[fn] !== 'off' && (
                        <select
                          className="input h-7 w-20 py-0 text-[11px]"
                          value={cfg.raidPunish[fn]}
                          onChange={(e) => patch({ raidPunish: { ...cfg.raidPunish, [fn]: e.target.value as SvmRaidAction } })}
                        >
                          {RAID_ACTIONS.map((a) => (
                            <option key={a} value={a}>
                              {a}
                            </option>
                          ))}
                        </select>
                      )}
                      <select
                        className={cx('input h-7 w-20 py-0 text-[11px]', cfg.raid[fn] === 'max' && 'text-rose-300', cfg.raid[fn] === 'on' && 'text-emerald-300')}
                        value={cfg.raid[fn]}
                        onChange={(e) => patch({ raid: { ...cfg.raid, [fn]: e.target.value as SvmGuardLevel } })}
                      >
                        <option value="off">off</option>
                        <option value="on">on</option>
                        <option value="max">max</option>
                      </select>
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={L('Portée antirole', 'Antirole scope')}>
                <select className="input h-7 py-0 text-[11px]" value={cfg.antiroleScope} onChange={(e) => patch({ antiroleScope: e.target.value as 'danger' | 'all' })}>
                  <option value="danger">{L('rôles dangereux', 'dangerous roles')}</option>
                  <option value="all">{L('tous les rôles', 'all roles')}</option>
                </select>
              </Field>
              <Field label={L('Portée blacklist-rank', 'Blrank scope')}>
                <select className="input h-7 py-0 text-[11px]" value={cfg.blrankScope} onChange={(e) => patch({ blrankScope: e.target.value as 'danger' | 'all' })}>
                  <option value="danger">{L('rôles dangereux', 'dangerous roles')}</option>
                  <option value="all">{L('tous les rôles', 'all roles')}</option>
                </select>
              </Field>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[12px] text-muted">{L('Blacklist-rank (jamais de rôle)', 'Blacklist-rank (never gets roles)')}</span>
              <select className="input h-7 w-20 py-0 text-[11px]" value={cfg.blrank} onChange={(e) => patch({ blrank: e.target.value as SvmGuardLevel })}>
                <option value="off">off</option>
                <option value="on">on</option>
                <option value="max">max</option>
              </select>
            </div>
            <IdListField label={L('Membres blacklist-rank', 'Blacklist-rank members')} value={cfg.blrankIds} onCommit={(ids) => patch({ blrankIds: ids })} />
            <IdListField label={L('Liste blanche antiraid', 'Antiraid whitelist')} hint={L('Membres/rôles exemptés (sauf protections « max »)', 'Members/roles exempt (except "max")')} value={cfg.whitelistIds} onCommit={(ids) => patch({ whitelistIds: ids })} />

            <Field label={L('Rôles pingés à la détection', 'Roles pinged on detection')}>
              <MultiPick options={roles} selected={cfg.raidPingRoleIds} kind="role" onToggle={(id) => patch({ raidPingRoleIds: toggleIn(cfg.raidPingRoleIds, id) })} />
            </Field>

            <Field label={t('svm.cfg.raidLog')}>
              <ChannelSelect channels={channels} value={cfg.raidLogChannelId} none={none} onChange={(id) => patch({ raidLogChannelId: id })} />
            </Field>
          </div>

          {/* Logs */}
          <div className={SECTION}>
            <div className={SECTION_TITLE}>{t('svm.cfg.logsSection')}</div>
            {(
              [
                ['modLogChannelId', 'svm.cfg.modLog'],
                ['messageLogChannelId', 'svm.cfg.messageLog'],
                ['voiceLogChannelId', 'svm.cfg.voiceLog'],
                ['roleLogChannelId', 'svm.cfg.roleLog'],
                ['boostLogChannelId', 'svm.cfg.boostLog']
              ] as const
            ).map(([key, label]) => (
              <Field key={key} label={t(label)}>
                <ChannelSelect channels={channels} value={cfg[key] as string | null} none={none} onChange={(id) => patch({ [key]: id })} />
              </Field>
            ))}
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-muted">{L('Logs de messages : mode diagnostic', 'Message logs: verbose/diagnostic')}</span>
              <Toggle on={cfg.messageLogVerbose} onChange={(v) => patch({ messageLogVerbose: v })} />
            </div>
            <Field label={L('Salons exclus des logs', 'Channels excluded from logs')}>
              <MultiPick options={channels} selected={cfg.noLogChannelIds} kind="channel" onToggle={(id) => patch({ noLogChannelIds: toggleIn(cfg.noLogChannelIds, id) })} />
            </Field>
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-muted">{t('svm.cfg.boostEmbed')}</span>
              <Toggle on={cfg.boostEmbed} onChange={(v) => patch({ boostEmbed: v })} />
            </div>
            {cfg.boostEmbed && (
              <Field label={t('svm.cfg.boostEmbedText')}>
                <input className="input" defaultValue={cfg.boostEmbedText} onBlur={(e) => patch({ boostEmbedText: e.target.value.slice(0, 1000) })} placeholder="💜 Merci {user} pour le boost de {guild} !" />
              </Field>
            )}
            <p className="text-[11px] text-faint">{t('svm.cfg.boostEmbedHint')}</p>
          </div>

          {/* Community & tools */}
          <div className={SECTION}>
            <div className={SECTION_TITLE}>{t('svm.cfg.community')}</div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-muted">{t('svm.cfg.publicCommands')}</span>
              <Toggle on={cfg.publicCommands} onChange={(v) => patch({ publicCommands: v })} />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-muted">{t('svm.cfg.embedColor')}</span>
              <input
                type="color"
                className="h-7 w-10 cursor-pointer rounded border border-line/10 bg-transparent"
                value={`#${(cfg.embedColor >>> 0).toString(16).padStart(6, '0').slice(-6)}`}
                onChange={(e) => patch({ embedColor: parseInt(e.target.value.replace('#', ''), 16) })}
              />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-muted">{L('Republier les annonces (autopublish)', 'Auto-publish announcements')}</span>
              <Toggle on={cfg.autopublish ?? false} onChange={(v) => patch({ autopublish: v })} />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] text-muted">{L('Effacer la commande après', 'Delete command message after')}</span>
              <div className="flex items-center gap-1.5">
                <NumIn value={cfg.autodeleteCmdSec ?? 0} min={0} max={60} onChange={(n) => patch({ autodeleteCmdSec: n })} />
                <span className="text-[11px] text-faint">s (0 = {L('off', 'off')})</span>
              </div>
            </div>
            <Field label={t('svm.cfg.suggestionChannel')}>
              <ChannelSelect channels={channels} value={cfg.suggestionChannelId} none={none} onChange={(id) => patch({ suggestionChannelId: id })} />
            </Field>
            <Field label={t('svm.cfg.tempvocHub')}>
              <input className="input font-mono" value={cfg.tempvocHubId ?? ''} onChange={(e) => patch({ tempvocHubId: e.target.value.trim() || null })} placeholder="ID salon vocal" />
            </Field>
            <Field label={L('Rôles jamais retirés (noderank)', 'Roles never stripped (noderank)')}>
              <MultiPick options={roles} selected={cfg.noderankRoleIds} kind="role" onToggle={(id) => patch({ noderankRoleIds: toggleIn(cfg.noderankRoleIds, id) })} />
            </Field>
            <Field label={L('Salons images uniquement', 'Image-only channels')}>
              <MultiPick options={channels} selected={cfg.picOnlyChannelIds} kind="channel" onToggle={(id) => patch({ picOnlyChannelIds: toggleIn(cfg.picOnlyChannelIds, id) })} />
            </Field>
            <p className="text-[11px] text-faint">{t('svm.cfg.communityHint')}</p>
          </div>

          {/* Join / leave */}
          <div className={SECTION}>
            <div className={SECTION_TITLE}>{L('Arrivée / départ', 'Join / leave')}</div>
            <Field label={L('Message de bienvenue', 'Welcome message')}>
              <input className="input" defaultValue={cfg.joinMessage ?? ''} onBlur={(e) => patch({ joinMessage: e.target.value.slice(0, 1500) || null })} placeholder="Bienvenue {user} sur {server} !" />
            </Field>
            <Field label={L('Salon de bienvenue', 'Welcome channel')}>
              <ChannelSelect channels={channels} value={cfg.joinChannelId ?? null} none={none} onChange={(id) => patch({ joinChannelId: id })} />
            </Field>
            <Field label={L('MP de bienvenue (privé)', 'Welcome DM (private)')}>
              <input className="input" defaultValue={cfg.joinDm ?? ''} onBlur={(e) => patch({ joinDm: e.target.value.slice(0, 1500) || null })} placeholder="{user} …" />
            </Field>
            <Field label={L('Rôles à l’arrivée (autorole)', 'Roles on join (autorole)')}>
              <MultiPick options={roles} selected={cfg.joinRoleIds ?? []} kind="role" onToggle={(id) => patch({ joinRoleIds: toggleIn(cfg.joinRoleIds ?? [], id) })} />
            </Field>
            <Field label={L('Message de départ', 'Goodbye message')}>
              <input className="input" defaultValue={cfg.leaveMessage ?? ''} onBlur={(e) => patch({ leaveMessage: e.target.value.slice(0, 1500) || null })} placeholder="{username} a quitté {server}." />
            </Field>
            <Field label={L('Salon de départ', 'Goodbye channel')}>
              <ChannelSelect channels={channels} value={cfg.leaveChannelId ?? null} none={none} onChange={(id) => patch({ leaveChannelId: id })} />
            </Field>
            <p className="text-[11px] text-faint">{L('Variables : {user} {username} {server} {count}', 'Placeholders: {user} {username} {server} {count}')}</p>
          </div>

          {/* Command console: run any command from the app */}
          <ConsoleRunner botId={botId} guildId={guild.id} channels={channels} prefix={cfg.prefix} running={running} L={L} />
        </div>
      )}
    </div>
  )
}

export function ServerMod(): ReactNode {
  const { t } = useApp()
  const [s, setS] = useState<SvmState>(EMPTY)
  const logRef = useRef<HTMLDivElement | null>(null)

  const refresh = (): void => void window.servermod.getState().then(setS)
  useEffect(() => {
    refresh()
    return window.servermod.onEvent(setS)
  }, [])
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [s.logs.length])

  const cfgFor = (guildId: string): SvmGuildConfig => s.configs.find((c) => c.guildId === guildId) ?? SVM_DEFAULT_CONFIG(guildId)

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<ShieldCheck className="size-6" />}
        title={t('mod.servermod.name')}
        subtitle={t('mod.servermod.desc')}
        actions={
          <button
            className={cx('btn gap-1.5', s.running ? 'btn-quiet' : 'btn-primary')}
            onClick={() => (s.running ? window.servermod.stop() : window.servermod.start()).then(setS)}
          >
            <Power className="size-4" /> {s.running ? t('svm.stop') : t('svm.start')}
          </button>
        }
      />

      <div className="flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/10 px-3.5 py-2.5 text-[12px] text-amber-200">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        <span>{t('svm.intentsWarn')}</span>
      </div>

      <BotsCard s={s} refresh={refresh} />

      {!s.currentBotId ? (
        <Card>
          <EmptyState icon={<ShieldCheck className="size-6" />} text={t('svm.noBot')} />
        </Card>
      ) : (
        <Card className="space-y-3">
          <SectionTitle title={t('svm.guilds.title')} hint={t('svm.guilds.hint')} />
          {s.guilds.length === 0 ? (
            <EmptyState icon={<Hash className="size-6" />} text={t('svm.guilds.none')} />
          ) : (
            <div className="space-y-2">
              {s.guilds.map((g) => (
                <GuildCard key={g.id} botId={s.currentBotId as string} guild={g} cfg={cfgFor(g.id)} refresh={refresh} running={s.running} />
              ))}
            </div>
          )}
        </Card>
      )}

      <ConsoleBox
        title={t('svm.logs')}
        scrollRef={logRef}
        actions={
          <button className="btn-quiet text-[12px]" onClick={() => window.servermod.clearLogs().then(setS)}>
            {t('svm.clearLogs')}
          </button>
        }
      >
        {s.logs.length === 0 ? (
          <span className="text-faint">{t('svm.logEmpty')}</span>
        ) : (
          s.logs.map((l, i) => (
            <div key={i} className={cx(l.level === 'error' && 'text-rose-400', l.level === 'warn' && 'text-amber-400', l.level === 'love' && 'text-accent', l.level === 'ok' && 'text-emerald-300')}>
              <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
              {l.guild ? <span className="text-muted">[{l.guild}] </span> : null}
              {l.text}
            </div>
          ))
        )}
      </ConsoleBox>
    </div>
  )
}
