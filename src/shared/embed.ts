// Contract for the Embed Studio module — build Discord embeds with a live
// preview, save them as templates, copy the ready-to-send JSON, and optionally
// POST to one of your own webhook URLs. Mostly local; the only network action
// is an explicit, user-triggered send to a webhook the user pastes.

export interface EmbedField {
  id: string
  name: string
  value: string
  inline: boolean
}

export interface EmbedData {
  // message content shown above the embed
  content: string
  author: string
  authorIcon: string
  authorUrl: string
  title: string
  url: string
  description: string
  color: number // 0xRRGGBB
  fields: EmbedField[]
  imageUrl: string
  thumbUrl: string
  footer: string
  footerIcon: string
  timestamp: boolean
}

export interface EmbedTemplate {
  id: string
  name: string
  data: EmbedData
  createdAt: number
}

export const ES = {
  getTemplates: 'es:getTemplates',
  saveTemplate: 'es:saveTemplate',
  deleteTemplate: 'es:deleteTemplate',
  send: 'es:send',
  event: 'es:event'
} as const

export interface EsApi {
  getTemplates(): Promise<EmbedTemplate[]>
  saveTemplate(name: string, data: EmbedData): Promise<EmbedTemplate[]>
  deleteTemplate(id: string): Promise<EmbedTemplate[]>
  send(webhookUrl: string, data: EmbedData): Promise<{ ok: boolean; error?: string }>
  onEvent(cb: (list: EmbedTemplate[]) => void): () => void
}

export const ES_DEFAULT_COLOR = 0x8b5cf6

export function emptyEmbed(): EmbedData {
  return {
    content: '',
    author: '',
    authorIcon: '',
    authorUrl: '',
    title: '',
    url: '',
    description: '',
    color: ES_DEFAULT_COLOR,
    fields: [],
    imageUrl: '',
    thumbUrl: '',
    footer: '',
    footerIcon: '',
    timestamp: false
  }
}

/** Convert the editor model to a Discord embed object (+ message content). */
export function toDiscordPayload(d: EmbedData): { content: string; embeds: unknown[] } {
  const embed: Record<string, unknown> = {}
  if (d.title) embed.title = d.title
  if (d.url) embed.url = d.url
  if (d.description) embed.description = d.description
  embed.color = d.color
  if (d.author) {
    embed.author = {
      name: d.author,
      ...(d.authorUrl ? { url: d.authorUrl } : {}),
      ...(d.authorIcon ? { icon_url: d.authorIcon } : {})
    }
  }
  const fields = d.fields.filter((f) => f.name.trim() || f.value.trim())
  if (fields.length) {
    embed.fields = fields.map((f) => ({
      name: f.name || '​',
      value: f.value || '​',
      inline: f.inline
    }))
  }
  if (d.imageUrl) embed.image = { url: d.imageUrl }
  if (d.thumbUrl) embed.thumbnail = { url: d.thumbUrl }
  if (d.footer || d.footerIcon) {
    embed.footer = {
      text: d.footer || '​',
      ...(d.footerIcon ? { icon_url: d.footerIcon } : {})
    }
  }
  if (d.timestamp) embed.timestamp = new Date().toISOString()
  return { content: d.content || '', embeds: [embed] }
}

export const hexToInt = (hex: string): number => parseInt(hex.replace('#', ''), 16) || 0
export const intToHex = (n: number): string => '#' + (n & 0xffffff).toString(16).padStart(6, '0')
