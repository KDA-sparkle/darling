import type { Priority, QuestCategory, QuestStatus, RewardType } from '@tracker-shared/schemas'
import { Icon } from '../components/Icons'

export const CATEGORIES: QuestCategory[] = ['play', 'stream', 'watch', 'in-game', 'other']
export const PRIORITIES: Priority[] = ['critical', 'high', 'normal', 'low']
export const REWARD_TYPES: RewardType[] = ['decoration', 'avatar-effect', 'orbs', 'game-item', 'game-code', 'other']
export const STATUSES: QuestStatus[] = ['not-started', 'in-progress', 'awaiting-claim', 'claimed']

export const CATEGORY_ICON: Record<QuestCategory, (typeof Icon)[keyof typeof Icon]> = {
  play: Icon.Gamepad,
  stream: Icon.Broadcast,
  watch: Icon.Eye,
  'in-game': Icon.Target,
  other: Icon.Sparkle
}

export const REWARD_ICON: Record<RewardType, (typeof Icon)[keyof typeof Icon]> = {
  decoration: Icon.Sparkle,
  'avatar-effect': Icon.Star,
  orbs: Icon.Gem,
  'game-item': Icon.Gamepad,
  'game-code': Icon.Lock,
  other: Icon.Gem
}

export const PRIORITY_TONE: Record<Priority, string> = {
  critical: 'border-danger/40 bg-danger/10 text-danger',
  high: 'border-warn/35 bg-warn/10 text-warn',
  normal: 'border-line/15 text-muted',
  low: 'border-line/10 text-faint'
}

export const STATUS_TONE: Record<QuestStatus, string> = {
  'not-started': 'border-line/15 text-muted',
  'in-progress': 'border-accent/35 bg-accent/10 text-accent',
  'awaiting-claim': 'border-ok/35 bg-ok/10 text-ok',
  claimed: 'border-line/10 text-faint'
}
