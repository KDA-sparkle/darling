import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { KeyRound, Play, Radar, RefreshCw, ScrollText, ShieldAlert, Square, Swords, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, ConsoleBox, EmptyState, PageHeader, Segmented, SectionTitle } from '../components/ui'
import { TokenPicker, TokenWarning } from '../components/TokenPicker'
import { appNotify } from '../lib/appNotify'
import type { QfJournalEntry, QfOAuthApp, QfQuest, QfState } from '@shared/questfarm'

type Tab = 'quests' | 'oauth' | 'journal'

function Stat({ label, value }: { label: string; value: number }): ReactNode {
  return (
    <div className="panel px-4 py-3 text-center">
      <div className="grad-text text-[22px] font-bold leading-none">{value}</div>
      <div className="mt-1 text-[11px] uppercase tracking-wide text-faint">{label}</div>
    </div>
  )
}

function QuestCard({ q }: { q: QfQuest }): ReactNode {
  const task = q.tasks.find((t) => t.supported && t.target) ?? q.tasks[0]
  const pct = task && task.target ? Math.min(100, Math.round((task.progress / task.target) * 100)) : 0
  return (
    <div className="panel overflow-hidden">
      {q.hero && (
        <img
          src={q.hero}
          alt=""
          className="h-20 w-full object-cover opacity-80"
          onError={(e) => {
            e.currentTarget.style.display = 'none'
          }}
        />
      )}
      <div className="space-y-2 p-3">
        <div className="flex items-center gap-2">
          {q.tile && (
            <img
              src={q.tile}
              alt=""
              className="size-8 rounded-md"
              onError={(e) => {
                e.currentTarget.style.display = 'none'
              }}
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-semibold text-ink">{q.name}</div>
            {q.reward && <div className="truncate text-[11px] text-accent">♦ {q.reward}</div>}
          </div>
          <span
            className={cx(
              'chip',
              q.claimed ? 'border-ok/30 bg-ok/10 text-ok' : q.completed ? 'border-info/30 bg-info/10 text-info' : 'border-line/15 text-faint'
            )}
          >
            {q.claimed ? '✓' : q.completed ? '●' : q.kind}
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-raised">
          <div className="h-full rounded-full" style={{ width: `${pct}%`, background: 'linear-gradient(90deg, rgb(var(--accent)), rgb(var(--accent-2)))' }} />
        </div>
      </div>
    </div>
  )
}

export function QuestFarm(): ReactNode {
  const { t, settings } = useApp()
  const [s, setS] = useState<QfState | null>(null)
  const [busy, setBusy] = useState(false)
  const [dryRun, setDryRun] = useState(false)
  const [achBypass, setAchBypass] = useState(false)
  const [tab, setTab] = useState<Tab>('quests')
  const [cookie, setCookie] = useState('')
  const [cookieBusy, setCookieBusy] = useState(false)
  const [oauth, setOauth] = useState<QfOAuthApp[] | null>(null)
  const [journal, setJournal] = useState<QfJournalEntry[] | null>(null)
  const logRef = useRef<HTMLDivElement | null>(null)

  const locale = settings.lang === 'en' ? 'en-US' : 'fr-FR'
  const fmtDate = (ms: number): string => new Date(ms).toLocaleString(locale)

  const refresh = useCallback((): void => {
    window.questfarm.getState().then(setS)
  }, [])
  const loadOAuth = useCallback((): void => {
    setOauth(null)
    window.questfarm.oauthList().then(setOauth)
  }, [])
  const loadJournal = useCallback((): void => {
    window.questfarm.journal().then(setJournal)
  }, [])

  useEffect(() => {
    refresh()
    loadJournal()
    return window.questfarm.onEvent((ev) => {
      refresh()
      if (ev.kind === 'claim') loadJournal()
      // Surface quest-farm errors (401 minor account, token issues…) as a toast
      // so they're seen even when this page isn't open.
      if (ev.kind === 'log' && ev.log?.level === 'error') {
        appNotify({ level: 'error', title: 'Quest Farm', message: ev.log.msg, moduleId: 'questfarm' })
      }
    })
  }, [refresh, loadJournal])

  useEffect(() => {
    if (tab === 'oauth' && oauth === null) loadOAuth()
  }, [tab, oauth, loadOAuth])

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [s?.logs.length])

  const connect = async (opts: { vaultId?: string; token?: string }): Promise<void> => {
    setBusy(true)
    try {
      const r = await window.questfarm.useToken(opts)
      if (r.ok) {
        await window.questfarm.scan()
        refresh()
      } else alert(r.error)
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (appItem: QfOAuthApp): Promise<void> => {
    if (!confirm(t('qf.oauth.confirm', { name: appItem.name }))) return
    setOauth(await window.questfarm.oauthRevoke(appItem.id))
  }

  const clearJournal = async (): Promise<void> => {
    if (!confirm(t('qf.journal.confirm'))) return
    setJournal(await window.questfarm.clearJournal())
  }

  const stats = s?.stats
  const tabs: { value: Tab; label: string }[] = [
    { value: 'quests', label: t('qf.tab.quests') },
    { value: 'oauth', label: t('qf.tab.oauth') },
    { value: 'journal', label: t('qf.tab.journal') }
  ]

  return (
    <div className="space-y-6">
      <PageHeader icon={<Swords className="size-6" />} title={t('mod.questfarm.name')} subtitle={t('mod.questfarm.desc')} />

      <TokenWarning />

      <div className="flex items-start gap-2.5 rounded-xl border border-warn/30 bg-warn/5 p-3.5 text-[12px] leading-relaxed text-warn">
        <ShieldAlert className="mt-0.5 size-4 shrink-0" />
        <span>{t('qf.ageWarn')}</span>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="space-y-5">
          <TokenPicker
            connected={!!s?.hasToken}
            connectedLabel={s?.user ? t('tok.connected', { user: s.user }) : ''}
            busy={busy}
            onConnect={connect}
            onDisconnect={() => window.questfarm.forget().then(setS)}
          />

          {s?.hasToken && (
            <Card className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[14px] font-semibold text-ink">{t('qf.cookie.title')}</span>
                <span className={cx('text-[11.5px] font-medium', s.hasCookie ? 'text-ok' : 'text-faint')}>
                  {s.hasCookie ? t('qf.cookie.set') : t('qf.cookie.none')}
                </span>
              </div>
              <p className="text-[11.5px] leading-relaxed text-faint">{t('qf.cookie.hint')}</p>
              <button
                className="btn-primary w-full"
                disabled={cookieBusy}
                onClick={() => {
                  setCookieBusy(true)
                  void window.questfarm
                    .autoCookie()
                    .then(setS)
                    .finally(() => setCookieBusy(false))
                }}
              >
                <RefreshCw className={cx('size-4', cookieBusy && 'animate-spin')} /> {t('qf.cookie.auto')}
              </button>
              <details className="text-[11.5px] text-faint">
                <summary className="cursor-pointer select-none hover:text-muted">{t('qf.cookie.manual')}</summary>
                <div className="mt-2 space-y-2">
                  <input
                    className="input"
                    value={cookie}
                    onChange={(e) => setCookie(e.target.value)}
                    placeholder="cf_clearance=…"
                  />
                  <button
                    className="btn-quiet w-full"
                    disabled={!cookie.trim()}
                    onClick={() => {
                      void window.questfarm.setCookie(cookie).then(setS)
                      setCookie('')
                    }}
                  >
                    {t('qf.cookie.save')}
                  </button>
                </div>
              </details>
            </Card>
          )}

          {s?.hasToken && (
            <Card className="space-y-3">
              <label className="flex items-center gap-2 text-[13px] text-ink">
                <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} /> {t('qf.dryRun')}
              </label>
              <label className="flex items-center gap-2 text-[13px] text-ink">
                <input type="checkbox" checked={achBypass} onChange={(e) => setAchBypass(e.target.checked)} /> {t('qf.achBypass')}
              </label>
              {achBypass && (
                <p className="rounded-lg border border-warn/25 bg-warn/5 p-2.5 text-[11px] leading-relaxed text-warn">
                  {t('qf.achWarn')}
                </p>
              )}
              <div className="flex gap-2">
                <button className="btn-quiet flex-1" onClick={() => window.questfarm.scan().then(refresh)}>
                  <Radar className="size-4" /> {t('qf.scan')}
                </button>
                {s.running ? (
                  <button className="btn-quiet flex-1 text-danger" onClick={() => window.questfarm.stop()}>
                    <Square className="size-4" /> {t('qf.stop')}
                  </button>
                ) : (
                  <button className="btn-primary flex-1" onClick={() => window.questfarm.start({ dryRun, achievementBypass: achBypass })}>
                    <Play className="size-4" /> {t('qf.start')}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Stat label={t('qf.found')} value={stats?.found ?? 0} />
                <Stat label={t('qf.completed')} value={stats?.completed ?? 0} />
                <Stat label={t('qf.claimed')} value={stats?.claimed ?? 0} />
                <Stat label={t('qf.credits')} value={stats?.credits ?? 0} />
              </div>
            </Card>
          )}
        </div>

        <div className="space-y-5">
          <Segmented value={tab} options={tabs} onChange={setTab} />

          {tab === 'quests' &&
            (s && s.quests.length > 0 ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {s.quests.map((q) => (
                  <QuestCard key={q.id} q={q} />
                ))}
              </div>
            ) : (
              <Card>
                <EmptyState icon={<Radar className="size-7" />} text={t('qf.noquests')} />
              </Card>
            ))}

          {tab === 'oauth' && (
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <SectionTitle title={t('qf.oauth.title')} />
                <button className="btn-ghost" onClick={loadOAuth}>
                  <KeyRound className="size-4" /> {t('qf.oauth.refresh')}
                </button>
              </div>
              {oauth === null ? (
                <div className="py-6 text-center text-[12px] text-faint">…</div>
              ) : oauth.length === 0 ? (
                <EmptyState icon={<KeyRound className="size-7" />} text={t('qf.oauth.empty')} />
              ) : (
                <div className="space-y-2">
                  {oauth.map((appItem) => (
                    <div key={appItem.id} className="panel flex items-center gap-3 p-3">
                      {appItem.icon ? (
                        <img
                          src={appItem.icon}
                          alt=""
                          className="size-9 shrink-0 rounded-lg"
                          onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
                        />
                      ) : (
                        <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-raised text-faint">
                          <KeyRound className="size-4" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-semibold text-ink">{appItem.name}</div>
                        {appItem.scopes.length > 0 && (
                          <div className="truncate text-[11px] text-faint">{appItem.scopes.join(' · ')}</div>
                        )}
                      </div>
                      <button className="btn-quiet shrink-0 text-danger" onClick={() => revoke(appItem)}>
                        <Trash2 className="size-4" /> {t('qf.oauth.revoke')}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {tab === 'journal' && (
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <SectionTitle title={t('qf.journal.title')} />
                {journal && journal.length > 0 && (
                  <button className="btn-quiet text-danger" onClick={clearJournal}>
                    <Trash2 className="size-4" /> {t('qf.journal.clear')}
                  </button>
                )}
              </div>
              {!journal || journal.length === 0 ? (
                <EmptyState icon={<ScrollText className="size-7" />} text={t('qf.journal.empty')} />
              ) : (
                <div className="space-y-2">
                  {journal.map((e, i) => (
                    <div key={`${e.id}-${i}`} className="panel flex items-center gap-3 p-3">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-semibold text-ink">{e.name}</div>
                        <div className="truncate text-[11px] text-faint">{fmtDate(e.at)}</div>
                      </div>
                      {e.reward && <span className="chip shrink-0 bg-accent/15 text-accent">♦ {e.reward}</span>}
                      {e.orbs > 0 && (
                        <span className="chip shrink-0 border-line/15 text-muted">{t('qf.journal.orbs', { n: e.orbs })}</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          <ConsoleBox title={t('qf.console')} scrollRef={logRef}>
            {(s?.logs ?? []).map((l, i) => (
              <div
                key={i}
                className={cx(
                  l.level === 'error' ? 'text-danger' : l.level === 'warn' ? 'text-warn' : l.level === 'ok' ? 'text-ok' : 'text-muted'
                )}
              >
                {l.msg}
              </div>
            ))}
          </ConsoleBox>
        </div>
      </div>
    </div>
  )
}
