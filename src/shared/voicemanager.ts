// Contract for the Voice Manager module. Connects ONE selfbot account and lets
// you join/leave a voice channel and toggle mute, deafen, stream (Go Live) and
// camera, by sending the gateway VOICE_STATE_UPDATE (op 4) opcode.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (against Discord
// ToS, ban risk) → needsToken:true. Treated as the user's OWN account.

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

export interface VmState {
  /** Gateway connection of the selfbot (not the voice link itself). */
  link: VmLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: VmAccountRef[]
  /** Whether the account is currently in a voice channel. */
  inVoice: boolean
  channelId: string | null
  channelName: string | null
  guildName: string | null
  /** Current voice flags (reflect the live voice state once in a channel). */
  mute: boolean
  deaf: boolean
  stream: boolean
  video: boolean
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
  clearLogs: 'vm:clearLogs',
  event: 'vm:event'
} as const

export interface VmApi {
  getState(): Promise<VmState>
  /** Pick which vault account to drive (null = none). */
  setAccount(id: string | null): Promise<VmState>
  /** Log the selfbot in (required before joining a voice channel). */
  connect(): Promise<VmState>
  /** Log the selfbot out. */
  disconnect(): Promise<VmState>
  /** Join a voice channel by its id. */
  join(channelId: string): Promise<VmState>
  /** Leave the current voice channel. */
  leave(): Promise<VmState>
  /** Toggle a voice flag (mute / deaf / stream / video) on or off. */
  setFlag(flag: VmFlag, on: boolean): Promise<VmState>
  clearLogs(): Promise<VmState>
  onEvent(cb: (s: VmState) => void): () => void
}
