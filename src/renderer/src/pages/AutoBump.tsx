import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Megaphone, Play, Plus, RefreshCw, Square, Trash2, Zap } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, ConsoleBox, PageHeader, SectionTitle } from '../components/ui'
import { TokenWarning } from '../components/TokenPicker'
import type { AbChannel, AbCommand, AbGuild, AbLog, AbState, AbTask } from '@shared/autobump'

function TaskForm({ onDone }: { onDone: () => void }): ReactNode {
  const { t } = useApp()
  const [guilds, setGuilds] = useState<AbGuild[]>([])
  const [channels, setChannels] = useState<AbChannel[]>([])
  const [commands, setCommands] = useState<AbCommand[]>([])
  const [guildId, setGuildId] = useState('')
  const [channelId, setChannelId] = useState('')
  const [cmdKey, setCmdKey] = useState('')
  const [interval, setInterval] = useState(120)
  const [jitter, setJitter] = useState(10)
  const [activeFrom, setActiveFrom] = useState('')
  const [activeTo, setActiveTo] = useState('')
  const [activeDays, setActiveDays] = useState<number[]>([])
  const [busy, setBusy] = useState(false)

  const toggleDay = (d: number): void =>
    setActiveDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]))

  useEffect(() => {
    window.autobump.guilds().then(setGuilds).catch(() => setGuilds([]))
  }, [])

  const loadChannels = (id: string): void => {
    setGuildId(id)
    setChannelId('')
    setCommands([])
    window.autobump.channels(id).then(setChannels).catch(() => setChannels([]))
  }
  const detect = (): void => {
    if (!channelId) return
    setBusy(true)
    window.autobump
      .commands(channelId)
      .then(setCommands)
      .catch(() => setCommands([]))
      .finally(() => setBusy(false))
  }

  const save = async (): Promise<void> => {
    const guild = guilds.find((g) => g.id === guildId)
    const channel = channels.find((c) => c.id === channelId)
    const cmd = commands.find((c) => `${c.botId}:${c.command}` === cmdKey)
    if (!guild || !channel || !cmd) return
    await window.autobump.saveTask({
      guildId: guild.id,
      guildName: guild.name,
      guildIcon: guild.icon,
      channelId: channel.id,
      channelName: channel.name,
      botId: cmd.botId,
      botName: cmd.botName,
      command: cmd.command,
      intervalMinutes: interval,
      jitterMinutes: jitter,
      activeFrom,
      activeTo,
      activeDays
    })
    onDone()
  }

  return (
    <Card className="space-y-3">
      <SectionTitle title={t('ab.add')} />
      <label className="block text-[12px] text-muted">{t('ab.guild')}</label>
      <select className="input" value={guildId} onChange={(e) => loadChannels(e.target.value)}>
        <option value="">-</option>
        {guilds.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
      </select>

      {guildId && (
        <>
          <label className="block text-[12px] text-muted">{t('ab.channel')}</label>
          <select className="input" value={channelId} onChange={(e) => setChannelId(e.target.value)}>
            <option value="">-</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.category ? `${c.category} / ` : ''}#{c.name}
              </option>
            ))}
          </select>
        </>
      )}

      {channelId && (
        <button className="btn-quiet w-full" onClick={detect} disabled={busy}>
          <RefreshCw className={cx('size-4', busy && 'animate-spin')} /> {t('ab.detect')}
        </button>
      )}

      {commands.length > 0 && (
        <>
          <label className="block text-[12px] text-muted">{t('ab.command')}</label>
          <select className="input" value={cmdKey} onChange={(e) => setCmdKey(e.target.value)}>
            <option value="">-</option>
            {commands.map((c) => (
              <option key={`${c.botId}:${c.command}`} value={`${c.botId}:${c.command}`}>
                {c.botName} · /{c.command}
              </option>
            ))}
          </select>
        </>
      )}

      <div className="flex gap-2">
        <label className="flex-1 text-[12px] text-muted">
          {t('ab.interval')}
          <input type="number" min={1} className="input mt-1" value={interval} onChange={(e) => setInterval(Number(e.target.value))} />
        </label>
        <label className="flex-1 text-[12px] text-muted">
          {t('ab.jitter')}
          <input type="number" min={0} className="input mt-1" value={jitter} onChange={(e) => setJitter(Number(e.target.value))} />
        </label>
      </div>

      <div className="rounded-lg border border-line/[0.06] p-3 space-y-2.5">
        <div className="text-[12px] font-medium text-ink">{t('ab.schedule')}</div>
        <div className="flex gap-2">
          <label className="flex-1 text-[12px] text-muted">
            {t('ab.activeFrom')}
            <input type="time" className="input mt-1" value={activeFrom} onChange={(e) => setActiveFrom(e.target.value)} />
          </label>
          <label className="flex-1 text-[12px] text-muted">
            {t('ab.activeTo')}
            <input type="time" className="input mt-1" value={activeTo} onChange={(e) => setActiveTo(e.target.value)} />
          </label>
        </div>
        <div>
          <div className="mb-1 text-[12px] text-muted">{t('ab.days')}</div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { d: 1, k: 'ab.day.mon' },
              { d: 2, k: 'ab.day.tue' },
              { d: 3, k: 'ab.day.wed' },
              { d: 4, k: 'ab.day.thu' },
              { d: 5, k: 'ab.day.fri' },
              { d: 6, k: 'ab.day.sat' },
              { d: 0, k: 'ab.day.sun' }
            ].map(({ d, k }) => {
              const on = activeDays.includes(d)
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleDay(d)}
                  className={cx(
                    'rounded-md px-2 py-1 text-[11.5px] transition',
                    on ? 'bg-accent/85 text-white' : 'bg-raised/60 text-muted hover:text-ink'
                  )}
                >
                  {t(k)}
                </button>
              )
            })}
          </div>
          <div className="mt-1 text-[11px] text-faint">{t('ab.daysHint')}</div>
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <button className="btn-ghost" onClick={onDone}>
          {t('ab.cancel')}
        </button>
        <button className="btn-primary" disabled={!cmdKey} onClick={save}>
          {t('ab.save')}
        </button>
      </div>
    </Card>
  )
}

function TaskRow({ task }: { task: AbTask }): ReactNode {
  const { t } = useApp()
  const left = task.enabled && task.nextAt ? Math.max(0, Math.ceil((task.nextAt - Date.now()) / 60000)) : null
  return (
    <div className="panel flex items-center gap-3 p-3">
      <span className={cx('size-2 shrink-0 rounded-full', task.enabled ? 'animate-pulseDot bg-ok' : 'bg-faint')} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium text-ink">
          {task.guildName} · #{task.channelName}
        </div>
        <div className="truncate text-[11px] text-faint">
          {task.botName} · /{task.command} · {t('ab.count', { n: task.count })}
          {left !== null && ` · ${t('ab.next', { m: left })}`}
        </div>
        {task.lastResult && <div className="truncate text-[11px] text-muted">{task.lastResult}</div>}
      </div>
      <button className="btn-ghost !px-2 !py-1.5" title={t('ab.now')} onClick={() => window.autobump.bumpNow(task.id)}>
        <Zap className="size-4 text-accent" />
      </button>
      {task.enabled ? (
        <button className="btn-ghost !px-2 !py-1.5" title={t('ab.stop')} onClick={() => window.autobump.stopTask(task.id)}>
          <Square className="size-4 text-warn" />
        </button>
      ) : (
        <button className="btn-ghost !px-2 !py-1.5" title={t('ab.start')} onClick={() => window.autobump.startTask(task.id)}>
          <Play className="size-4 text-ok" />
        </button>
      )}
      <button className="btn-ghost !px-2 !py-1.5 hover:!text-danger" title={t('ab.remove')} onClick={() => window.autobump.removeTask(task.id)}>
        <Trash2 className="size-4" />
      </button>
    </div>
  )
}

export function AutoBump(): ReactNode {
  const { t } = useApp()
  const [s, setS] = useState<AbState | null>(null)
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState(false)
  const logRef = useRef<HTMLDivElement | null>(null)

  const refresh = (): void => {
    window.autobump.getState().then(setS)
  }
  useEffect(() => {
    refresh()
    const offs = [
      window.autobump.onTasks(() => refresh()),
      window.autobump.onLog(() => refresh()),
      window.autobump.onEvent((st) => setS(st))
    ]
    const tick = window.setInterval(refresh, 30000)
    return () => {
      offs.forEach((o) => o())
      window.clearInterval(tick)
    }
  }, [])
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [s?.logs.length])

  const online = s?.link === 'online'

  return (
    <div className="space-y-6">
      <PageHeader icon={<Megaphone className="size-6" />} title={t('mod.autobump.name')} subtitle={t('mod.autobump.desc')} />

      <TokenWarning />

      {(s?.accounts.length ?? 0) === 0 ? (
        <Card>
          <p className="py-6 text-center text-[13px] text-faint">{t('ab.noAccounts')}</p>
        </Card>
      ) : (
        <Card className="space-y-4">
          <SectionTitle title={t('ab.connTitle')} />
          <select
            className="input"
            value={s?.accountId ?? ''}
            disabled={online || busy}
            onChange={(e) => void window.autobump.setAccount(e.target.value || null).then(setS)}
          >
            <option value="">{t('ab.accountPlaceholder')}</option>
            {(s?.accounts ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
                {a.username ? ` (${a.username})` : ''}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-3">
            {online ? (
              <button className="btn-quiet" onClick={() => void window.autobump.disconnect().then(setS)}>
                {t('ab.disconnect')}
              </button>
            ) : (
              <button
                className="btn-primary"
                disabled={!s?.accountId || busy}
                onClick={() => {
                  setBusy(true)
                  void window.autobump.connect().then((st) => {
                    setS(st)
                    setBusy(false)
                  })
                }}
              >
                {busy ? t('ab.connecting') : t('ab.connect')}
              </button>
            )}
            {s?.error && <span className="text-[12px] text-rose-400">{s.error}</span>}
          </div>
        </Card>
      )}

      {s?.connected && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <SectionTitle title={t('ab.tasks')} />
              {!adding && (
                <button className="btn-quiet" onClick={() => setAdding(true)}>
                  <Plus className="size-4" /> {t('ab.add')}
                </button>
              )}
            </div>
            {adding && <TaskForm onDone={() => setAdding(false)} />}
            {s.tasks.length === 0 && !adding ? (
              <Card>
                <p className="py-6 text-center text-[13px] text-faint">{t('ab.none')}</p>
              </Card>
            ) : (
              <div className="space-y-2">
                {s.tasks.map((task) => (
                  <TaskRow key={task.id} task={task} />
                ))}
              </div>
            )}
          </div>

          <ConsoleBox title={t('ab.console')} heightClass="h-[60vh]" scrollRef={logRef}>
            {(s.logs ?? []).map((l: AbLog, i) => (
              <div key={i} className={cx(l.level === 'error' ? 'text-danger' : l.level === 'warn' ? 'text-warn' : l.level === 'love' ? 'text-accent' : 'text-muted')}>
                {l.task ? `[${l.task}] ` : ''}
                {l.text}
              </div>
            ))}
          </ConsoleBox>
        </div>
      )}
    </div>
  )
}
