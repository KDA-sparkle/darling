// Contract for the Voice Manager module. Connects ONE primary selfbot account
// and lets you join/leave a voice channel and toggle mute, deafen, stream (Go
// Live, via op 18/22) and camera, by sending the gateway VOICE_STATE_UPDATE
// (op 4) opcode. On top of that:
//  - telemetry: total time in voice, a session history, a live session clock.
//  - automation: auto-reconnect, leave-when-alone, auto-follow a user, and an
//    auto-disconnect timer.
//  - multi-account: enrol extra vault accounts and bulk join/leave a channel.
//  - participants: who is in the channel and their audio state.
//
// Drives Discord *user* tokens through discord.js-selfbot-v13 (against Discord
// ToS, ban risk) → needsToken:true. Treated as the user's OWN accounts.

export type VmLink = 'offline' | 'connecting' | 'online' | 'error'
export type VmFlag = 'mute' | 'deaf' | 'stream' | 'video'

export interface VmLog {
  level: string
  text: string
  at: number
}

export interface VmAccountRef {
  id: string
  label: string
  username: string | null
}

export interface VmSession {
  channelName: string
  guildName: string | null
  startedAt: number
  endedAt: number
  seconds: number
}

export interface VmParticipant {
  id: string
  name: string
  bot: boolean
  mute: boolean
  deaf: boolean
  stream: boolean
  video: boolean
}

export interface VmAutomation {
  autoReconnect: boolean
  leaveWhenAlone: boolean
  autoFollow: boolean
  followTargetId: string
  /** Auto-leave after this many minutes (0 = off). */
  disconnectMinutes: number
}

export interface VmSecondary {
  id: string
  label: string
  username: string | null
  link: VmLink
  inVoice: boolean
  channelId: string | null
  channelName: string | null
}

export const VM_TIMERS = [0, 5, 15, 30, 60, 120] as const

export interface VmState {
  /** Gateway connection of the primary selfbot (not the voice link itself). */
  link: VmLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: VmAccountRef[]
  /** Whether the primary account is currently in a voice channel. */
  inVoice: boolean
  channelId: string | null
  channelName: string | null
  guildName: string | null
  /** Current voice flags (reflect the live voice state once in a channel). */
  mute: boolean
  deaf: boolean
  stream: boolean
  video: boolean
  // --- telemetry ---
  totalSeconds: number
  /** Epoch ms the current session started (null = not in voice). */
  sessionStart: number | null
  sessions: VmSession[]
  // --- participants ---
  participants: VmParticipant[]
  // --- automation ---
  automation: VmAutomation
  // --- multi-account ---
  /** Vault account ids enrolled as secondaries. */
  secondaryIds: string[]
  secondaries: VmSecondary[]
  logs: VmLog[]
}

export const VM = {
  getState: 'vm:getState',
  setAccount: 'vm:setAccount',
  connect: 'vm:connect',
  disconnect: 'vm:disconnect',
  join: 'vm:join',
  leave: 'vm:leave',
  setFlag: 'vm:setFlag',
  setAutomation: 'vm:setAutomation',
  clearHistory: 'vm:clearHistory',
  setSecondaries: 'vm:setSecondaries',
  joinAll: 'vm:joinAll',
  leaveAll: 'vm:leaveAll',
  leaveSecondary: 'vm:leaveSecondary',
  clearLogs: 'vm:clearLogs',
  event: 'vm:event'
} as const

export const VM_DEFAULT_AUTOMATION: VmAutomation = {
  autoReconnect: false,
  leaveWhenAlone: false,
  autoFollow: false,
  followTargetId: '',
  disconnectMinutes: 0
}

export interface VmApi {
  getState(): Promise<VmState>
  /** Pick which vault account is the primary (null = none). */
  setAccount(id: string | null): Promise<VmState>
  /** Log the primary selfbot in (required before joining a voice channel). */
  connect(): Promise<VmState>
  /** Log the primary selfbot out. */
  disconnect(): Promise<VmState>
  /** Join a voice channel by its id. */
  join(channelId: string): Promise<VmState>
  /** Leave the current voice channel. */
  leave(): Promise<VmState>
  /** Toggle a voice flag (mute / deaf / stream / video) on or off. */
  setFlag(flag: VmFlag, on: boolean): Promise<VmState>
  /** Merge an automation patch; persisted and applied live. */
  setAutomation(patch: Partial<VmAutomation>): Promise<VmState>
  /** Wipe the session history and total time. */
  clearHistory(): Promise<VmState>
  /** Enrol vault accounts as secondaries (connects them). */
  setSecondaries(ids: string[]): Promise<VmState>
  /** Join all secondaries to a channel (defaults to the primary's channel). */
  joinAll(channelId?: string): Promise<VmState>
  /** Make every secondary leave voice. */
  leaveAll(): Promise<VmState>
  /** Make one secondary leave voice. */
  leaveSecondary(id: string): Promise<VmState>
  clearLogs(): Promise<VmState>
  onEvent(cb: (s: VmState) => void): () => void
}
