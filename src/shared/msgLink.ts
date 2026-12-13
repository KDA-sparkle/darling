// Build a clickable Discord message link, shared by every module that logs a
// message (hub rework, cross-cutting). A guild id points at the server message;
// no guild id (a DM or group DM) uses the "@me" scope.
//
//   https://discord.com/channels/<guildId | @me>/<channelId>/<messageId>

const ID = /^\d{5,25}$/

export interface MsgRef {
  guildId?: string | null
  channelId?: string | null
  messageId?: string | null
}

/** Returns the canonical message URL, or null if the ids are not usable. */
export function messageLink(guildId: string | null | undefined, channelId: string | null | undefined, messageId: string | null | undefined): string | null {
  const ch = String(channelId ?? '').trim()
  const msg = String(messageId ?? '').trim()
  if (!ID.test(ch) || !ID.test(msg)) return null
  const g = String(guildId ?? '').trim()
  const scope = ID.test(g) ? g : '@me'
  return `https://discord.com/channels/${scope}/${ch}/${msg}`
}

/** Convenience overload taking a {guildId, channelId, messageId} object. */
export function messageLinkOf(ref: MsgRef | null | undefined): string | null {
  if (!ref) return null
  return messageLink(ref.guildId, ref.channelId, ref.messageId)
}
