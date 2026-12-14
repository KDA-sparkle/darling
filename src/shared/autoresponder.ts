// Contract for the Auto Responder module. Connects ONE selfbot account and
// auto-replies to messages that match rules you define: keyword / exact /
// starts-with / ends-with / regex / all-of / any-of matching, response rotation,
// placeholders, per-rule cooldowns, typing simulation and scope filters.
// Ported from the "Auto Responder [UI]" selfbot script.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Treated as the user's OWN account.

import type { MsgRef } from './msgLink'

export type ArpLink = 'offline' | 'connecting' | 'online' | 'error'

export type ArpMatchType = 'contains' | 'exact' | 'startswith' | 'endswith' | 'regex' | 'all_of' | 'any_of'
export type ArpScope = 'everywhere' | 'servers_only' | 'dms_only'
export type ArpReplyMode = 'reply' | 'message' | 'dm'

export interface ArpAccountRef {
  id: string
  label: string
  username: string | null
}

export interface ArpRule {
  id: string
  name: string
  enabled: boolean
  matchType: ArpMatchType
  caseSensitive: boolean
  /** For regex, a single pattern; otherwise a list of keywords. */
  triggers: string[]
  /** One is picked at random each time the rule fires. */
  responses: string[]
  scope: ArpScope
  replyMode: ArpReplyMode
  /** When replying, ping the author. */
  mentionAuthor: boolean
  /** Only fire when you are mentioned (or your message is replied to). */
  mentionOnly: boolean
  /** Optional guild id filter ('' = any server). */
  guildId: string
  /** Emoji to react with (optional). */
  reactionEmojis: string[]
  /** Seconds to wait before this rule can fire again for the same user. */
  userCooldown: number
  /** Seconds to wait before this rule can fire again at all. */
  ruleCooldown: number
  /** Delete our own reply after N seconds (0 = keep). */
  autoDeleteSeconds: number
  triggersCount: number
  lastTriggered: number
}

export interface ArpGlobals {
  /** Minimum seconds between any two responses, across all rules. */
  globalCooldown: number
  /** Default per-user cooldown applied to new rules. */
  defaultUserCooldown: number
  /** Show a typing indicator before sending (human-like). */
  typingSimulation: boolean
  /** Skip messages from bots. */
  ignoreBots: boolean
  /** Skip direct messages entirely. */
  ignoreDms: boolean
  /** Require a mention for every rule, regardless of the rule's own setting. */
  mentionOnlyDefault: boolean
  /** Only act in this server ('' = all servers). */
  targetGuildId: string
}

export interface ArpConfig extends ArpGlobals {
  rules: ArpRule[]
}

export interface ArpStats {
  totalResponses: number
  lastRule: string
  lastAt: number
}

export interface ArpLog extends MsgRef {
  rule: string
  author: string
  guild: string
  at: number
}

export interface ArpState {
  link: ArpLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: ArpAccountRef[]
  enabled: boolean
  config: ArpConfig
  stats: ArpStats
  logs: ArpLog[]
}

export const ARP = {
  getState: 'arp:getState',
  setAccount: 'arp:setAccount',
  connect: 'arp:connect',
  disconnect: 'arp:disconnect',
  setEnabled: 'arp:setEnabled',
  setGlobals: 'arp:setGlobals',
  saveRule: 'arp:saveRule',
  deleteRule: 'arp:deleteRule',
  toggleRule: 'arp:toggleRule',
  clearStats: 'arp:clearStats',
  clearLog: 'arp:clearLog',
  event: 'arp:event'
} as const

export const ARP_DEFAULT_CONFIG: ArpConfig = {
  globalCooldown: 2.5,
  defaultUserCooldown: 15,
  typingSimulation: true,
  ignoreBots: true,
  ignoreDms: false,
  mentionOnlyDefault: false,
  targetGuildId: '',
  rules: []
}

export function newArpRule(): ArpRule {
  return {
    id: `rule_${Date.now()}`,
    name: '',
    enabled: true,
    matchType: 'contains',
    caseSensitive: false,
    triggers: [],
    responses: [],
    scope: 'everywhere',
    replyMode: 'reply',
    mentionAuthor: true,
    mentionOnly: false,
    guildId: '',
    reactionEmojis: [],
    userCooldown: 15,
    ruleCooldown: 4,
    autoDeleteSeconds: 0,
    triggersCount: 0,
    lastTriggered: 0
  }
}

export const ARP_PLACEHOLDERS: string[] = [
  '{user}',
  '{username}',
  '{display_name}',
  '{user_id}',
  '{server}',
  '{channel}',
  '{count}',
  '{time}',
  '{date}',
  '{choose:a|b|c}',
  '{random:1-10}'
]

export interface ArpApi {
  getState(): Promise<ArpState>
  setAccount(id: string | null): Promise<ArpState>
  connect(): Promise<ArpState>
  disconnect(): Promise<ArpState>
  setEnabled(on: boolean): Promise<ArpState>
  setGlobals(patch: Partial<ArpGlobals>): Promise<ArpState>
  saveRule(rule: ArpRule): Promise<ArpState>
  deleteRule(id: string): Promise<ArpState>
  toggleRule(id: string): Promise<ArpState>
  clearStats(): Promise<ArpState>
  clearLog(): Promise<ArpState>
  onEvent(cb: (s: ArpState) => void): () => void
}
