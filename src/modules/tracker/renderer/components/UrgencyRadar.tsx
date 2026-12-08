import { groupByUrgency, isOpen, expiresAtMs, type UrgencyBucket } from '@tracker-shared/quests'
import type { Quest } from '@tracker-shared/schemas'
import { DAY, HOUR, formatCountdown } from '@tracker-shared/time'
import { useApp } from '../lib/store'
import { Icon } from './Icons'
import { BUCKET_TONE, Panel, Tip, cx } from './ui'

const SIZE = 280
const C = SIZE / 2
const BANDS: Record<'soon' | 'today' | 'later', [number, number]> = {
  soon: [14, 52],
  today: [56, 92],
  later: [96, 128]
}
const RING_COLOR: Record<'soon' | 'today' | 'later', string> = {
  soon: 'rgb(var(--danger))',
  today: 'rgb(var(--warn))',
  later: 'rgb(var(--accent))'
}

/** Stable pseudo-random angle per quest so blips don't jump between renders. */
function angleFor(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return ((h >>> 0) % 3600) / 10
}

function radiusFor(q: Quest, bucket: 'soon' | 'today' | 'later', now: Date, soonMs: number): number {
  const left = (expiresAtMs(q) ?? now.getTime()) - now.getTime()
  const [r0, r1] = BANDS[bucket]
  let f: number
  if (bucket === 'soon') f = left / soonMs
  else if (bucket === 'today') f = (left - soonMs) / Math.max(HOUR, DAY - soonMs)
  else f = Math.log(Math.max(1, left / DAY)) / Math.log(14)
  return r0 + Math.max(0, Math.min(1, f)) * (r1 - r0)
}

export function UrgencyRadar() {
  const { state, now, timeZone, t, editQuest } = useApp()
  const soonH = state.settings.soonThresholdHours
  const groups = groupByUrgency(state.quests.filter(isOpen), now, timeZone, soonH)
  const columns: UrgencyBucket[] = ['soon', 'today', 'later', 'none']

  return (
    <Panel title={t('radar.title')} icon="Radar" featured className="col-span-full" actions={<span className="text-[11.5px] text-faint">{t('radar.subtitle', { h: soonH })}</span>}>
      <div className="grid grid-cols-[auto_1fr] items-center gap-8 max-[1100px]:grid-cols-1">
        <div className="relative mx-auto" style={{ width: SIZE, height: SIZE }}>
          <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={t('radar.aria', { soon: groups.soon.length, today: groups.today.length, later: groups.later.length, none: groups.none.length })}>
            <defs>
              <radialGradient id="radar-bg" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="rgb(var(--accent))" stopOpacity="0.16" />
                <stop offset="100%" stopColor="rgb(var(--accent))" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="sweep" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="rgb(var(--accent))" stopOpacity="0" />
                <stop offset="100%" stopColor="rgb(var(--accent))" stopOpacity="0.35" />
              </linearGradient>
            </defs>
            <circle cx={C} cy={C} r={130} fill="url(#radar-bg)" />
            {(['later', 'today', 'soon'] as const).map((b) => (
              <circle key={b} cx={C} cy={C} r={BANDS[b][1]} fill="none" stroke={RING_COLOR[b]} strokeOpacity={0.28} strokeWidth={1} />
            ))}
            {[0, 45, 90, 135].map((a) => (
              <line
                key={a}
                x1={C + Math.cos((a * Math.PI) / 180) * 130}
                y1={C + Math.sin((a * Math.PI) / 180) * 130}
                x2={C - Math.cos((a * Math.PI) / 180) * 130}
                y2={C - Math.sin((a * Math.PI) / 180) * 130}
                stroke="rgb(var(--line))"
                strokeOpacity={0.05}
              />
            ))}
            <g className="origin-center animate-sweep" style={{ transformOrigin: `${C}px ${C}px` }}>
              <path d={`M${C},${C} L${C + 130},${C} A130,130 0 0,0 ${C + 130 * Math.cos(-0.6)},${C + 130 * Math.sin(-0.6)} Z`} fill="url(#sweep)" />
            </g>
            {(['soon', 'today', 'later'] as const).flatMap((b) =>
              groups[b].map((q) => {
                const a = (angleFor(q.id) * Math.PI) / 180
                const r = radiusFor(q, b, now, soonH * HOUR)
                return (
                  <g key={q.id}>
                    <circle cx={C + Math.cos(a) * r} cy={C + Math.sin(a) * r} r={9} fill={RING_COLOR[b]} opacity={0.14} className={b === 'soon' ? 'animate-pulseDot' : undefined} />
                    <circle cx={C + Math.cos(a) * r} cy={C + Math.sin(a) * r} r={4} fill={RING_COLOR[b]}>
                      <title>{`${q.title} — ${formatCountdown((expiresAtMs(q) ?? 0) - now.getTime())}`}</title>
                    </circle>
                  </g>
                )
              })
            )}
          </svg>
          <Icon.Heart
            filled
            size={16}
            className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 animate-heartbeat text-accent drop-shadow-[0_0_6px_rgb(var(--accent))]"
          />
          <div className="pointer-events-none absolute inset-x-0 -bottom-1 text-center font-mono text-[10px] uppercase tracking-[0.2em] text-faint">
            {t('radar.legend')}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {columns.map((b) => {
            const tone = BUCKET_TONE[b]
            const list = groups[b]
            return (
              <div key={b} className={cx('rounded-xl border p-3', tone.ring, b !== 'none' && tone.bg)}>
                <div className="mb-2 flex items-center justify-between">
                  <span className={cx('flex items-center gap-1.5 text-[12px] font-semibold', tone.text)}>
                    <span className={cx('h-2 w-2 rounded-full', tone.dot)} />
                    {t(`bucket.${b}`)}
                  </span>
                  <span className={cx('font-display text-[20px] font-semibold tabular-nums', tone.text)}>{list.length}</span>
                </div>
                <ul className="space-y-1">
                  {list.slice(0, 4).map((q) => (
                    <li key={q.id}>
                      <button onClick={() => editQuest(q.id)} className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[12px] hover:bg-line/5">
                        <span className="min-w-0 flex-1 truncate">{q.title}</span>
                        {q.deadline.expiresAt && (
                          <span className="font-mono text-[11px] text-muted">{formatCountdown(Date.parse(q.deadline.expiresAt) - now.getTime())}</span>
                        )}
                      </button>
                    </li>
                  ))}
                  {list.length > 4 && <li className="px-1.5 text-[11.5px] text-faint">{t('common.andMore', { n: list.length - 4 })}</li>}
                  {list.length === 0 && <li className="px-1.5 text-[11.5px] text-faint">{t('radar.empty')}</li>}
                </ul>
                {b === 'none' && list.length > 0 && (
                  <Tip text={t('radar.noneHint')}>
                    <span tabIndex={0} className="mt-2 block px-1.5 text-[11px] text-faint underline decoration-dotted">
                      {t('radar.noneWhy')}
                    </span>
                  </Tip>
                )}
              </div>
            )
          })}
        </div>
      </div>
      {groups.expired.length > 0 && <p className="mt-4 text-[12px] text-faint">{t('radar.expiredCount', { n: groups.expired.length })}</p>}
    </Panel>
  )
}
