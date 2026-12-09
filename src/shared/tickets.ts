// Contract for the Ticket Manager module — a real Discord *bot* that runs a
// button-based support-ticket system over the official gateway + REST.
//
// Like Greeter and Twitch Notif this is NOT a selfbot: it drives a real bot token,
// so there is no ToS/ban risk. Bot tokens are stored OS-encrypted
// (safeStorage/DPAPI). The bot needs the "Manage Channels" permission in the guild
// to open/close ticket channels, and must NOT have an Interactions Endpoint URL
// set in the dev portal (otherwise interactions bypass the gateway).

export interface TkBot {
  id: string
  label: string
  botName: string | null
  botAvatar: string | null
  createdAt: number
  link: 'live' | 'connecting' | 'offline'
  detail: string | null
}

export interface TkGuildChannels {
  guildId: string
  guildName: string
  guildIcon: string | null
  channels: { id: string; name: string; type: number }[]
  roles: { id: string; name: string }[]
}

/** One ticket panel: a bot posts a button in a guild; clicks open private channels. */
export interface TkPanel {
  id: string
  botId: string
  guildId: string
  guildName: string
  // where the "open a ticket" button message is posted
  panelChannelId: string
  // optional category new ticket channels are created under
  categoryId: string | null
  // optional role granted read access to every ticket (support team)
  supportRoleId: string | null
  buttonLabel: string
  panelTitle: string
  panelMessage: string
  // message posted inside each freshly-opened ticket channel
  ticketMessage: string
  enabled: boolean
  // runtime (persisted)
  openedCount: number
  lastOpenedName: string | null
  lastError: string | null
}

export interface TkOpenTicket {
  channelId: string
  panelId: string
  guildId: string
  userId: string
  username: string
  openedAt: number
}

export interface TkLog {
  level: string
  text: string
  guild: string | null
  at: number
}

export interface TkState {
  encryptionOk: boolean
  bots: TkBot[]
  panels: TkPanel[]
  open: TkOpenTicket[]
  running: boolean
  logs: TkLog[]
}

export const TK = {
  getState: 'tk:getState',
  addBot: 'tk:addBot',
  removeBot: 'tk:removeBot',
  listGuilds: 'tk:listGuilds',
  savePanel: 'tk:savePanel',
  removePanel: 'tk:removePanel',
  togglePanel: 'tk:togglePanel',
  postPanel: 'tk:postPanel',
  closeTicket: 'tk:closeTicket',
  start: 'tk:start',
  stop: 'tk:stop',
  clearLogs: 'tk:clearLogs',
  event: 'tk:event'
} as const

export interface TkApi {
  getState(): Promise<TkState>
  addBot(label: string, token: string): Promise<{ ok: boolean; error?: string; bot?: TkBot }>
  removeBot(id: string): Promise<TkState>
  listGuilds(botId: string): Promise<TkGuildChannels[]>
  savePanel(data: Partial<TkPanel>): Promise<TkPanel>
  removePanel(id: string): Promise<TkState>
  togglePanel(id: string, enabled: boolean): Promise<TkState>
  postPanel(id: string): Promise<{ ok: boolean; error?: string }>
  closeTicket(channelId: string): Promise<{ ok: boolean; error?: string }>
  start(): Promise<TkState>
  stop(): Promise<TkState>
  clearLogs(): Promise<TkState>
  onEvent(cb: (s: TkState) => void): () => void
}

export const TK_DEFAULTS = {
  buttonLabel: '🎫 Ouvrir un ticket',
  panelTitle: 'Besoin d’aide ?',
  panelMessage: 'Clique sur le bouton ci-dessous pour ouvrir un ticket privé avec le staff.',
  ticketMessage: 'Bienvenue {mention} ! Décris ton problème, le staff arrive. ♡'
}

/** Resolve {user}/{mention} placeholders in ticket messages. */
export function renderTicket(tpl: string, vars: { user: string; mention: string }): string {
  return (tpl || '').replace(/\{user\}/g, vars.user).replace(/\{mention\}/g, vars.mention)
}
