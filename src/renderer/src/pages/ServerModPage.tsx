import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ShieldCheck, Power, Plus, Trash2, AlertTriangle, ChevronDown, Hash } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, ConsoleBox, Field, PageHeader, SectionTitle, Toggle, EmptyState } from '../components/ui'
import type { SvmGuardLevel, SvmGuild, SvmGuildConfig, SvmOption, SvmState } from '@shared/servermod'
import { SVM_DEFAULT_CONFIG, SVM_RAID_FNS } from '@shared/servermod'

const EMPTY: SvmState = {
  running: false,
  encryptionOk: true,
  bots: [],
  currentBotId: null,
  guilds: [],
  configs: [],
  logs: []
}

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

function GuildCard({ botId, guild, cfg, refresh }: { botId: string; guild: SvmGuild; cfg: SvmGuildConfig; refresh: () => void }): ReactNode {
  const { t } = useApp()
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
  const toggleRole = (id: string): void => {
    const next = cfg.modRoleIds.includes(id) ? cfg.modRoleIds.filter((x) => x !== id) : [...cfg.modRoleIds, id]
    patch({ modRoleIds: next })
  }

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
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('svm.cfg.prefix')}>
              <input className="input w-24 font-mono" value={cfg.prefix} maxLength={5} onChange={(e) => patch({ prefix: e.target.value || '+' })} />
            </Field>
            <Field label={t('svm.cfg.clearLimit')}>
              <input className="input w-28" type="number" min={1} max={100} value={cfg.clearLimit} onChange={(e) => patch({ clearLimit: Math.min(100, Math.max(1, Number(e.target.value) || 1)) })} />
            </Field>
          </div>

          <div className="flex items-center gap-2">
            <Toggle on={cfg.useTimeout} onChange={(v) => patch({ useTimeout: v })} />
            <span className="text-[12px] text-muted">{t('svm.cfg.timeout')}</span>
          </div>
          {!cfg.useTimeout && (
            <Field label={t('svm.cfg.muteRole')}>
              <select className="input" value={cfg.muteRoleId ?? ''} onChange={(e) => patch({ muteRoleId: e.target.value || null })}>
                <option value="">{t('svm.cfg.none')}</option>
                {(roles ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </Field>
          )}

          <Field label={t('svm.cfg.logChannel')}>
            <select className="input" value={cfg.logChannelId ?? ''} onChange={(e) => patch({ logChannelId: e.target.value || null })}>
              <option value="">{t('svm.cfg.none')}</option>
              {(channels ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                </option>
              ))}
            </select>
          </Field>

          <Field label={t('svm.cfg.modRoles')} hint={t('svm.cfg.modRolesHint')}>
            {roles === null ? (
              <span className="text-[11px] text-faint">…</span>
            ) : roles.length === 0 ? (
              <span className="text-[11px] text-faint">{t('svm.cfg.none')}</span>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {roles.map((r) => {
                  const on = cfg.modRoleIds.includes(r.id)
                  return (
                    <button
                      key={r.id}
                      onClick={() => toggleRole(r.id)}
                      className={cx('rounded-md border px-2 py-1 text-[11px] font-medium transition', on ? 'border-accent/60 bg-accent/15 text-ink' : 'border-line/10 text-muted hover:border-line/25')}
                    >
                      {r.name}
                    </button>
                  )
                })}
              </div>
            )}
          </Field>

          <div className="space-y-3 rounded-lg border border-line/10 bg-white/[0.02] p-3">
            <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">{t('svm.cfg.automod')}</div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-muted">{t('svm.cfg.antispam')}</span>
              <div className="flex items-center gap-2">
                {cfg.antispam && (
                  <span className="text-[11px] text-faint">
                    {cfg.antispamCount}/{cfg.antispamWindow}s
                  </span>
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
                {cfg.antimassmention && (
                  <input className="input h-7 w-16 py-0 text-[11px]" type="number" min={2} value={cfg.antimassmentionCount} onChange={(e) => patch({ antimassmentionCount: Math.max(2, Number(e.target.value) || 2) })} />
                )}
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
                  onBlur={() =>
                    patch({
                      badwords: bw
                        .split(',')
                        .map((w) => w.trim().toLowerCase())
                        .filter(Boolean)
                    })
                  }
                  placeholder="mot1, mot2, …"
                />
              </Field>
            )}
            <p className="text-[11px] text-faint">{t('svm.cfg.punishHint', { ladder: cfg.punishments.map((p) => `${p.strikes}→${p.action}`).join(', ') || '—' })}</p>
          </div>

          <div className="space-y-3 rounded-lg border border-line/10 bg-white/[0.02] p-3">
            <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">{t('svm.cfg.antiraid')}</div>

            <div className="flex items-center justify-between">
              <span className="text-[12px] text-muted">{t('svm.cfg.antitoken')}</span>
              <div className="flex items-center gap-2">
                <input className="input h-7 w-14 py-0 text-[11px]" type="number" min={1} value={cfg.antitokenCount} onChange={(e) => patch({ antitokenCount: Math.max(1, Number(e.target.value) || 1) })} />
                <span className="text-[11px] text-faint">/</span>
                <input className="input h-7 w-14 py-0 text-[11px]" type="number" min={1} value={cfg.antitokenWindow} onChange={(e) => patch({ antitokenWindow: Math.max(1, Number(e.target.value) || 1) })} />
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
                <input
                  className="input h-7 w-16 py-0 text-[11px]"
                  type="number"
                  min={0}
                  value={cfg.creationLimitMs ? Math.round(cfg.creationLimitMs / 86_400_000) : 0}
                  onChange={(e) => {
                    const days = Math.max(0, Number(e.target.value) || 0)
                    patch({ creationLimitMs: days > 0 ? days * 86_400_000 : null })
                  }}
                />
                <span className="text-[11px] text-faint">{t('svm.cfg.days')}</span>
              </div>
            </div>

            <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
              {SVM_RAID_FNS.map((fn) => (
                <div key={fn} className="flex items-center justify-between gap-2">
                  <span className="text-[12px] text-muted">{t(`svm.raid.${fn}`)}</span>
                  <div className="flex items-center gap-1.5">
                    {(fn === 'antiban' || fn === 'antieveryone' || fn === 'antideco') && cfg.raid[fn] !== 'off' && (
                      <span className="text-[10px] text-faint">
                        {fn === 'antiban' ? `${cfg.antibanCount}/${cfg.antibanWindow}s` : fn === 'antieveryone' ? `${cfg.antieveryoneCount}/${cfg.antieveryoneWindow}s` : `${cfg.antidecoCount}/${cfg.antidecoWindow}s`}
                      </span>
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
              ))}
            </div>

            <Field label={t('svm.cfg.raidLog')}>
              <select className="input" value={cfg.raidLogChannelId ?? ''} onChange={(e) => patch({ raidLogChannelId: e.target.value || null })}>
                <option value="">{t('svm.cfg.none')}</option>
                {(channels ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.name}
                  </option>
                ))}
              </select>
            </Field>

            <p className="text-[11px] text-faint">{t('svm.cfg.raidHint', { wl: String(cfg.whitelistIds.length), bl: String(cfg.blrankIds.length) })}</p>
          </div>

          <div className="space-y-3 rounded-lg border border-line/10 bg-white/[0.02] p-3">
            <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">{t('svm.cfg.logsSection')}</div>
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
                <select className="input" value={(cfg[key] as string | null) ?? ''} onChange={(e) => patch({ [key]: e.target.value || null })}>
                  <option value="">{t('svm.cfg.none')}</option>
                  {(channels ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      #{c.name}
                    </option>
                  ))}
                </select>
              </Field>
            ))}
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

          <div className="space-y-3 rounded-lg border border-line/10 bg-white/[0.02] p-3">
            <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">{t('svm.cfg.community')}</div>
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
            <Field label={t('svm.cfg.suggestionChannel')}>
              <select className="input" value={cfg.suggestionChannelId ?? ''} onChange={(e) => patch({ suggestionChannelId: e.target.value || null })}>
                <option value="">{t('svm.cfg.none')}</option>
                {(channels ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('svm.cfg.tempvocHub')}>
              <input className="input font-mono" value={cfg.tempvocHubId ?? ''} onChange={(e) => patch({ tempvocHubId: e.target.value.trim() || null })} placeholder="ID salon vocal" />
            </Field>
            <p className="text-[11px] text-faint">{t('svm.cfg.communityHint')}</p>
          </div>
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
                <GuildCard key={g.id} botId={s.currentBotId as string} guild={g} cfg={cfgFor(g.id)} refresh={refresh} />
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
