import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { MessageSquare, Power, Plus, Pencil, Trash2, Check, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Toggle, Field, ConsoleBox, EmptyState } from '../components/ui'
import { MsgLink } from '../components/MsgLink'
import {
  ARP_DEFAULT_CONFIG,
  newArpRule,
  type ArpGlobals,
  type ArpMatchType,
  type ArpReplyMode,
  type ArpRule,
  type ArpScope,
  type ArpState
} from '@shared/autoresponder'

const EMPTY: ArpState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  enabled: false,
  config: { ...ARP_DEFAULT_CONFIG, rules: [] },
  stats: { totalResponses: 0, lastRule: 'None', lastAt: 0 },
  logs: []
}

const LINK_STYLE: Record<ArpState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

const MATCH_TYPES: ArpMatchType[] = ['contains', 'exact', 'startswith', 'endswith', 'regex', 'all_of', 'any_of']
const SCOPES: ArpScope[] = ['everywhere', 'servers_only', 'dms_only']
const REPLY_MODES: ArpReplyMode[] = ['reply', 'message', 'dm']

export function AutoResponderPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<ArpState>(EMPTY)
  const [draft, setDraft] = useState<ArpRule | null>(null)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.autoresponder.getState().then(setState)
    return window.autoresponder.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const g = state.config
  const setGlobal = (patch: Partial<ArpGlobals>): void => {
    void window.autoresponder.setGlobals(patch).then(setState)
  }

  const startNew = (): void => setDraft(newArpRule())
  const startEdit = (r: ArpRule): void => setDraft({ ...r })
  const cancelEdit = (): void => setDraft(null)
  const saveDraft = (): void => {
    if (!draft) return
    void window.autoresponder.saveRule(draft).then(setState)
    setDraft(null)
  }
  const patchDraft = (p: Partial<ArpRule>): void => setDraft((d) => (d ? { ...d, ...p } : d))

  const draftValid = !!draft && draft.triggers.length > 0 && draft.responses.length > 0

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <MessageSquare className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-[22px] font-bold text-ink">{t('mod.autoresponder.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('arr.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`arr.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<MessageSquare className="size-6" />} text={t('arr.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('arr.connTitle')} hint={t('arr.connHint')} />
            <Field label={t('arr.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.autoresponder.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('arr.accountPlaceholder')}</option>
                {state.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                    {a.username ? ` (${a.username})` : ''}
                  </option>
                ))}
              </select>
            </Field>
            <div className="flex items-center gap-3">
              {online ? (
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.autoresponder.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('arr.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.autoresponder.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('arr.connecting') : t('arr.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-semibold text-ink">{t('arr.master')}</div>
              <div className="mt-0.5 text-[12px] text-muted">{t('arr.masterHint')}</div>
            </div>
            <Toggle on={state.enabled} onChange={(v) => void window.autoresponder.setEnabled(v).then(setState)} label={t('arr.master')} />
          </Card>

          <Card className="space-y-4">
            <SectionTitle title={t('arr.settingsTitle')} hint={t('arr.settingsHint')} />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label={t('arr.globalCd')} hint={t('arr.globalCdHint')}>
                <input
                  className="input"
                  type="number"
                  min={0.5}
                  step={0.5}
                  value={g.globalCooldown}
                  onChange={(e) => setGlobal({ globalCooldown: Math.max(0.5, Number(e.target.value) || 0.5) })}
                />
              </Field>
              <Field label={t('arr.userCd')} hint={t('arr.userCdHint')}>
                <input
                  className="input"
                  type="number"
                  min={0}
                  step={1}
                  value={g.defaultUserCooldown}
                  onChange={(e) => setGlobal({ defaultUserCooldown: Math.max(0, Number(e.target.value) || 0) })}
                />
              </Field>
            </div>
            <Field label={t('arr.targetGuild')} hint={t('arr.targetGuildHint')}>
              <input
                className="input"
                value={g.targetGuildId}
                placeholder={t('arr.targetGuildPh')}
                onChange={(e) => setGlobal({ targetGuildId: e.target.value.replace(/\D/g, '') })}
              />
            </Field>
            <div className="flex flex-wrap gap-x-8 gap-y-3">
              <label className="flex items-center gap-2 text-[13px] text-ink">
                <Toggle on={g.typingSimulation} onChange={(v) => setGlobal({ typingSimulation: v })} /> {t('arr.typing')}
              </label>
              <label className="flex items-center gap-2 text-[13px] text-ink">
                <Toggle on={g.ignoreBots} onChange={(v) => setGlobal({ ignoreBots: v })} /> {t('arr.ignoreBots')}
              </label>
              <label className="flex items-center gap-2 text-[13px] text-ink">
                <Toggle on={g.ignoreDms} onChange={(v) => setGlobal({ ignoreDms: v })} /> {t('arr.ignoreDms')}
              </label>
              <label className="flex items-center gap-2 text-[13px] text-ink">
                <Toggle on={g.mentionOnlyDefault} onChange={(v) => setGlobal({ mentionOnlyDefault: v })} /> {t('arr.mentionDefault')}
              </label>
            </div>
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <SectionTitle title={t('arr.rulesTitle')} hint={`${g.rules.length} · ${state.stats.totalResponses} ${t('arr.sent')}`} />
              {!draft && (
                <button className="btn-primary inline-flex items-center gap-1.5 !py-1.5" onClick={startNew}>
                  <Plus className="size-4" /> {t('arr.newRule')}
                </button>
              )}
            </div>

            {draft && (
              <div className="space-y-4 rounded-xl border border-accent/40 bg-accent/[0.04] p-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <Field label={t('arr.ruleName')}>
                    <input className="input" value={draft.name} placeholder={t('arr.ruleNamePh')} onChange={(e) => patchDraft({ name: e.target.value })} />
                  </Field>
                  <Field label={t('arr.matchType')}>
                    <select className="input" value={draft.matchType} onChange={(e) => patchDraft({ matchType: e.target.value as ArpMatchType })}>
                      {MATCH_TYPES.map((m) => (
                        <option key={m} value={m}>
                          {t(`arr.match.${m}`)}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Field label={t('arr.triggers')} hint={draft.matchType === 'regex' ? t('arr.triggersRegexHint') : t('arr.triggersHint')}>
                  <input
                    className="input"
                    value={draft.triggers.join(draft.matchType === 'regex' ? '' : ', ')}
                    placeholder={t('arr.triggersPh')}
                    onChange={(e) => {
                      const v = e.target.value
                      patchDraft({
                        triggers:
                          draft.matchType === 'regex'
                            ? v.trim()
                              ? [v]
                              : []
                            : v
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean)
                      })
                    }}
                  />
                </Field>
                <Field label={t('arr.responses')} hint={t('arr.responsesHint')}>
                  <textarea
                    className="input min-h-[72px] resize-y"
                    value={draft.responses.join('\n')}
                    placeholder={t('arr.responsesPh')}
                    onChange={(e) =>
                      patchDraft({
                        responses: e.target.value
                          .split(/\n|\|\|/)
                          .map((s) => s.trim())
                          .filter(Boolean)
                      })
                    }
                  />
                </Field>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <Field label={t('arr.scope')}>
                    <select className="input" value={draft.scope} onChange={(e) => patchDraft({ scope: e.target.value as ArpScope })}>
                      {SCOPES.map((s) => (
                        <option key={s} value={s}>
                          {t(`arr.scope.${s}`)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t('arr.replyMode')}>
                    <select className="input" value={draft.replyMode} onChange={(e) => patchDraft({ replyMode: e.target.value as ArpReplyMode })}>
                      {REPLY_MODES.map((m) => (
                        <option key={m} value={m}>
                          {t(`arr.reply.${m}`)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t('arr.ruleGuild')}>
                    <input
                      className="input"
                      value={draft.guildId}
                      placeholder={t('arr.ruleGuildPh')}
                      onChange={(e) => patchDraft({ guildId: e.target.value.replace(/\D/g, '') })}
                    />
                  </Field>
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <Field label={t('arr.ruleUserCd')}>
                    <input
                      className="input"
                      type="number"
                      min={0}
                      value={draft.userCooldown}
                      onChange={(e) => patchDraft({ userCooldown: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </Field>
                  <Field label={t('arr.autoDelete')}>
                    <input
                      className="input"
                      type="number"
                      min={0}
                      value={draft.autoDeleteSeconds}
                      onChange={(e) => patchDraft({ autoDeleteSeconds: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </Field>
                  <Field label={t('arr.reactions')}>
                    <input
                      className="input"
                      value={draft.reactionEmojis.join(', ')}
                      placeholder={t('arr.reactionsPh')}
                      onChange={(e) =>
                        patchDraft({
                          reactionEmojis: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean)
                        })
                      }
                    />
                  </Field>
                </div>
                <div className="flex flex-wrap gap-x-8 gap-y-3">
                  <label className="flex items-center gap-2 text-[13px] text-ink">
                    <Toggle on={draft.caseSensitive} onChange={(v) => patchDraft({ caseSensitive: v })} /> {t('arr.caseSensitive')}
                  </label>
                  <label className="flex items-center gap-2 text-[13px] text-ink">
                    <Toggle on={draft.mentionOnly} onChange={(v) => patchDraft({ mentionOnly: v })} /> {t('arr.mentionOnly')}
                  </label>
                  <label className="flex items-center gap-2 text-[13px] text-ink">
                    <Toggle on={draft.mentionAuthor} onChange={(v) => patchDraft({ mentionAuthor: v })} /> {t('arr.mentionAuthor')}
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <button className="btn-primary inline-flex items-center gap-1.5" disabled={!draftValid} onClick={saveDraft}>
                    <Check className="size-4" /> {t('arr.saveRule')}
                  </button>
                  <button className="btn-quiet inline-flex items-center gap-1.5" onClick={cancelEdit}>
                    <X className="size-4" /> {t('arr.cancel')}
                  </button>
                </div>
              </div>
            )}

            {g.rules.length === 0 && !draft ? (
              <EmptyState icon={<MessageSquare className="size-6" />} text={t('arr.rulesEmpty')} />
            ) : (
              <div className="divide-y divide-line">
                {g.rules.map((r) => (
                  <div key={r.id} className="flex items-center gap-3 py-2.5">
                    <Toggle on={r.enabled} onChange={() => void window.autoresponder.toggleRule(r.id).then(setState)} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-ink">{r.name || r.triggers[0] || t('arr.untitled')}</div>
                      <div className="truncate text-[12px] text-muted">
                        <span className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[11px] text-faint">{t(`arr.match.${r.matchType}`)}</span>{' '}
                        {r.triggers.join(', ')} · {r.triggersCount} {t('arr.hits')}
                      </div>
                    </div>
                    <button className="btn-ghost !px-2 !py-1" title={t('arr.edit')} onClick={() => startEdit(r)}>
                      <Pencil className="size-4" />
                    </button>
                    <button
                      className="btn-ghost !px-2 !py-1 hover:!text-danger"
                      title={t('arr.delete')}
                      onClick={() => void window.autoresponder.deleteRule(r.id).then(setState)}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <ConsoleBox
            title={`${t('arr.log')} · ${state.stats.totalResponses}`}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.autoresponder.clearLog().then(setState)}>
                {t('arr.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('arr.logEmpty')}</span>
            ) : (
              state.logs.map((l, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <span className="min-w-0 flex-1 truncate">
                    <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
                    <b className="text-ink">{l.rule}</b> · {l.author} · {l.guild}
                  </span>
                  {l.messageId ? (
                    <MsgLink guildId={l.guildId} channelId={l.channelId} messageId={l.messageId} className="shrink-0 text-[11px]" />
                  ) : null}
                </div>
              ))
            )}
          </ConsoleBox>
        </>
      )}
    </div>
  )
}
