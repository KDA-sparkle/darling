// Rules of the per-bot module switches of the Bot Hub. Every bot module serves
// several bots at once, so a switch is stored per bot and never moves settings.
import type { BhLink } from './bots'

/** In the order the Bot Hub lists them. */
export const BOT_MODULE_IDS = ['servermod', 'greeter', 'tickets', 'twitch', 'ttsbot'] as const
export type BotModuleId = (typeof BOT_MODULE_IDS)[number]

/** botId -> the user's choice. No entry: the bot runs as soon as it has settings. */
export type BotSwitches = Record<string, boolean>

export type BotModuleStatus = 'off' | 'connecting' | 'active' | 'setup' | 'error'

export interface BotModule {
  id: BotModuleId
  on: boolean
  status: BotModuleStatus
  /** What is missing or what failed: an i18n key, or the raw error text. */
  note: string | null
  /** The bot has settings here but was switched off in the Bot Hub. */
  held: boolean
}

export const botRuns = (switches: BotSwitches | undefined, botId: string): boolean => switches?.[botId] !== false

export const botSwitchOn = (running: boolean, switches: BotSwitches | undefined, botId: string, configured: boolean): boolean =>
  running && (switches?.[botId] ?? configured)

/**
 * Flips one bot. Switching a bot on while the module is stopped starts the module
 * for that bot only: the bots in `wakes` (those that would start with it) stay off.
 */
export function turnBot(
  running: boolean,
  switches: BotSwitches | undefined,
  botId: string,
  on: boolean,
  wakes: string[]
): { running: boolean; switches: BotSwitches } {
  const next: BotSwitches = { ...switches, [botId]: on }
  if (on && !running) for (const other of wakes) if (other !== botId) next[other] = false
  return { running: running || on, switches: next }
}

export function botModule(
  id: BotModuleId,
  f: {
    running: boolean
    switches: BotSwitches | undefined
    botId: string
    configured: boolean
    missing?: string | null
    error?: string | null
    link?: BhLink
    detail?: string | null
  }
): BotModule {
  const on = botSwitchOn(f.running, f.switches, f.botId, f.configured)
  const held = f.configured && !botRuns(f.switches, f.botId)
  const link = f.link ?? 'live'
  // A connection Discord refuses explains whatever else went wrong.
  const cause = link === 'error' ? CAUSES[f.detail ?? ''] : undefined
  const error = cause ?? f.error ?? (link === 'error' ? f.detail || 'bh.err.link' : null)
  const status: BotModuleStatus = !on ? 'off' : error ? 'error' : f.missing ? 'setup' : link === 'live' ? 'active' : 'connecting'
  return { id, on, held, status, note: status === 'error' ? error : status === 'setup' ? (f.missing ?? null) : null }
}

/** Connection causes the user can act on: hub code -> i18n key. */
export const CAUSES: Record<string, string> = {
  'intents-privilegies-desactives': 'bh.err.intents',
  'token-refuse': 'bh.err.revoked',
  'trop-de-connexions': 'bh.err.limit'
}
