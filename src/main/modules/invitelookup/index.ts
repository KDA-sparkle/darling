import { BrowserWindow, ipcMain } from 'electron'
import { IL, type IlInvite, type IlState } from '@shared/invitelookup'
import { moduleLog } from '../../logging'

const flog = moduleLog('invitelookup')
const MAX_LOGS = 60
const API = 'https://discord.com/api/v10'
const CDN = 'https://cdn.discordapp.com'

const VERIF: Record<number, string> = {
  0: 'Aucune',
  1: 'Faible (email vérifié)',
  2: 'Moyenne (inscrit 5 min+)',
  3: 'Haute (membre 10 min+)',
  4: 'Très haute (téléphone vérifié)'
}
const CHAN: Record<number, string> = {
  0: 'Salon texte',
  2: 'Salon vocal',
  4: 'Catégorie',
  5: 'Salon annonces',
  13: 'Salon stage',
  15: 'Forum'
}

export function setupInviteLookup(getWindow: () => BrowserWindow | null): () => void {
  let loading = false
  let error: string | null = null
  let result: IlInvite | null = null
  let logs: IlState['logs'] = []

  const state = (): IlState => ({ loading, error, result, logs })
  const push = (): void => {
    getWindow()?.webContents.send(IL.event, state())
  }
  const log = (level: string, text: string): void => {
    logs = [{ level, text, at: Date.now() }, ...logs].slice(0, MAX_LOGS)
    push()
  }

  const lookup = async (raw: string): Promise<{ ok: boolean; error?: string }> => {
    let code = String(raw || '').trim()
    code = code.replace(/^https?:\/\//i, '').replace(/discord\.gg\//i, '').replace(/discord\.com\/invite\//i, '')
    code = code.split('/').pop()!.split('?')[0]
    if (!code) return { ok: false, error: 'Code invalide' }

    loading = true
    error = null
    push()
    try {
      const res = await fetch(`${API}/invites/${encodeURIComponent(code)}?with_counts=true&with_expiration=true`, {
        headers: { 'User-Agent': 'DiscordBot (Darling Invite Lookup, 1.0)' }
      })
      loading = false
      if (res.status === 404) {
        error = 'Invitation introuvable ou expirée'
        push()
        return { ok: false, error }
      }
      if (res.status === 429) {
        error = 'Rate limit, réessaie dans un instant'
        push()
        return { ok: false, error }
      }
      if (!res.ok) {
        error = `HTTP ${res.status}`
        push()
        return { ok: false, error }
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const d = (await res.json()) as any
      const g = d.guild || {}
      const inv = d.inviter || {}
      const ch = d.channel || {}
      const features: string[] = Array.isArray(g.features) ? g.features : []
      let serverTag: string | null = null
      if (features.includes('GUILD_TAGS') && d.profile && d.profile.tag) serverTag = d.profile.tag

      result = {
        code: d.code || code,
        serverName: g.name || 'Serveur inconnu',
        serverId: g.id || '?',
        description: g.description || null,
        iconUrl: g.icon ? `${CDN}/icons/${g.id}/${g.icon}.png?size=256` : null,
        memberCount: d.approximate_member_count || 0,
        onlineCount: d.approximate_presence_count || 0,
        verificationLevel: VERIF[g.verification_level] ?? 'Inconnue',
        boostCount: g.premium_subscription_count || 0,
        boostTier: g.premium_tier || 0,
        inviterTag: inv.username
          ? inv.discriminator && inv.discriminator !== '0'
            ? `${inv.username}#${inv.discriminator}`
            : inv.username
          : null,
        inviterId: inv.id || null,
        channelName: ch.name || null,
        channelType: CHAN[ch.type] ?? (ch.type != null ? `Type ${ch.type}` : null),
        features,
        serverTag,
        expiresAt: d.expires_at || null
      }
      log('love', `invitation : ${result.serverName} ♥`)
      push()
      return { ok: true }
    } catch (err) {
      loading = false
      error = (err as Error).message || String(err)
      log('error', error)
      return { ok: false, error }
    }
  }

  ipcMain.handle(IL.getState, (): IlState => state())
  ipcMain.handle(IL.lookup, async (_e, code: string) => lookup(String(code)))
  ipcMain.handle(IL.clearLog, (): IlState => {
    logs = []
    return state()
  })

  flog.info('module Invite Lookup prêt')

  return () => {
    ipcMain.removeHandler(IL.getState)
    ipcMain.removeHandler(IL.lookup)
    ipcMain.removeHandler(IL.clearLog)
  }
}
