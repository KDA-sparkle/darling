import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Play, Radar, Square, Swords } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, ConsoleBox, EmptyState, PageHeader } from '../components/ui'
import { TokenPicker, TokenWarning } from '../components/TokenPicker'
import type { QfQuest, QfState } from '@shared/questfarm'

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
  const { t } = useApp()
  const [s, setS] = useState<QfState | null>(null)
  const [busy, setBusy] = useState(false)
  const [dryRun, setDryRun] = useState(false)
  const logRef = useRef<HTMLDivElement | null>(null)

  const refresh = (): void => {
    window.questfarm.getState().then(setS)
  }
  useEffect(() => {
    refresh()
    return window.questfarm.onEvent(() => refresh())
  }, [])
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

  const stats = s?.stats
  return (
    <div className="space-y-6">
      <PageHeader icon={<Swords className="size-6" />} title={t('mod.questfarm.name')} subtitle={t('mod.questfarm.desc')} />

      <TokenWarning />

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
            <Card className="space-y-3">
              <label className="flex items-center gap-2 text-[13px] text-ink">
                <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} /> {t('qf.dryRun')}
              </label>
              <div className="flex gap-2">
                <button className="btn-quiet flex-1" onClick={() => window.questfarm.scan().then(refresh)}>
                  <Radar className="size-4" /> {t('qf.scan')}
                </button>
                {s.running ? (
                  <button className="btn-quiet flex-1 text-danger" onClick={() => window.questfarm.stop()}>
                    <Square className="size-4" /> {t('qf.stop')}
                  </button>
                ) : (
                  <button className="btn-primary flex-1" onClick={() => window.questfarm.start({ dryRun })}>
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
          {s && s.quests.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {s.quests.map((q) => (
                <QuestCard key={q.id} q={q} />
              ))}
            </div>
          ) : (
            <Card>
              <EmptyState icon={<Radar className="size-7" />} text={t('qf.noquests')} />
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
