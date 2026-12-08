import type { TKey, TVars } from '@tracker-shared/i18n'
import type { Reason } from '@tracker-shared/planner'
import { formatCountdown, formatMinutes } from '@tracker-shared/time'

type T = (key: TKey, vars?: TVars) => string

/** Human-readable explanation for each planner reason. */
export function reasonText(t: T, r: Reason): string {
  switch (r.code) {
    case 'expires-in':
      return t('reason.expiresIn', { v: formatCountdown(r.ms), source: t(`prov.adj.${r.source}`) })
    case 'no-deadline':
      return t('reason.noDeadline')
    case 'effort':
      return t('reason.effort', { v: formatMinutes(r.minutes) })
    case 'effort-unknown':
      return t('reason.effortUnknown')
    case 'priority':
      return t('reason.priority', { p: t(`priority.${r.priority}`) })
    case 'fit':
      return t(`fit.${r.fit}`)
  }
}

export const FIT_TONE = {
  fits: 'text-ok',
  tight: 'text-warn',
  'at-risk': 'text-danger',
  'unknown-effort': 'text-muted',
  'no-deadline': 'text-muted'
} as const
