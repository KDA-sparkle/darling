import { app, BrowserWindow, ipcMain } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  SVM,
  SVM_DEFAULT_CONFIG,
  type SvmBot,
  type SvmGuild,
  type SvmGuildConfig,
  type SvmLog,
  type SvmLogLevel,
  type SvmOption,
  type SvmResult,
  type SvmSanction,
  type SvmSanctionKind,
  type SvmState
} from '@shared/servermod'
import type { BhLink } from '@shared/bots'
import { botHub, type BotGuildInfo, type BotLink, type BotMessage } from '../../bots/hub'
import { botRegistry } from '../../bots/registry'
import { addBotValidated, listBots, revealBot, removeBot as vaultRemoveBot } from '../../bots/vault'
import { moduleLog } from '../../logging'

const DISCORD_API = 'https://discord.com/api/v10'

// GUILDS | GUILD_MEMBERS | GUILD_MESSAGES | MESSAGE_CONTENT. The last two are
// needed to read command text; MESSAGE_CONTENT and GUILD_MEMBERS are privileged
// and must be enabled in the Discord developer portal.
const INTENTS = (1 << 0) | (1 << 1) | (1 << 9) | (1 << 15)

const PERM_ADMIN = 1n << 3n
const SEND_MESSAGES = 1n << 11n
const MAX_TIMEOUT_MS = 28 * 24 * 3600 * 1000

interface PersistBot {
  guilds: Record<string, SvmGuildConfig>
  // guildId -> userId -> sanctions
  sanctions: Record<string, Record<string, SvmSanction[]>>
}
interface Store {
  running: boolean
  bots: Record<string, PersistBot>
}

const emptyBot = (): PersistBot => ({ guilds: {}, sanctions: {} })

interface RoleMeta {
  id: string
  name: string
  perms: bigint
  managed: boolean
  position: number
}

const bhLink = (l: BotLink): BhLink => l

const iconUrl = (guildId: string, icon: string | null): string | null =>
  icon ? `https://cdn.discordapp.com/icons/${guildId}/${icon}.png?size=32` : null

const parseDuration = (s: string): number | null => {
  const m = /^(\d+)\s*(s|m|h|d|w)$/i.exec((s || '').trim())
  if (!m) return null
  const n = Number(m[1])
  const unit = m[2].toLowerCase()
  const mult = unit === 's' ? 1000 : unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : unit === 'd' ? 86_400_000 : 604_800_000
  return n * mult
}

// Pull user ids out of a parameter string: mentions or raw ids, several allowed
// when separated by ",," (the Crow Bots convention).
const parseTargets = (raw: string): string[] => {
  const out: string[] = []
  for (const piece of raw.split(',,')) {
    const m = /<@!?(\d+)>/.exec(piece) || /(\d{15,25})/.exec(piece)
    if (m && !out.includes(m[1])) out.push(m[1])
  }
  return out
}

export function setupServerMod(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'servermod')
  const storePath = join(dir, 'store.json')

  const load = (): Store => {
    try {
      const raw = JSON.parse(readFileSync(storePath, 'utf8')) as Partial<Store>
      return { running: !!raw.running, bots: raw.bots && typeof raw.bots === 'object' ? (raw.bots as Record<string, PersistBot>) : {} }
    } catch {
      return { running: false, bots: {} }
    }
  }
  let store = load()
  const persist = (): void => {
    try {
      mkdirSync(dir, { recursive: true })
      writeFileSync(storePath, JSON.stringify(store, null, 2), 'utf8')
    } catch {
      /* best-effort */
    }
  }

  // ---- runtime caches (not persisted) --------------------------------------
  const connected = new Set<string>()
  const linkByBot = new Map<string, { link: BhLink; detail: string | null }>()
  const guildsByBot = new Map<string, BotGuildInfo[]>()
  const rolesByGuild = new Map<string, Map<string, RoleMeta>>() // `${botId}:${guildId}`
  const ownerByGuild = new Map<string, string>()
  let currentBotId: string | null = null
  let logs: SvmLog[] = []

  const flog = moduleLog('servermod')
  const log = (level: SvmLogLevel, text: string, guild: string | null = null): void => {
    logs.push({ level, text, guild, at: Date.now() })
    if (logs.length > 400) logs = logs.slice(-300)
    flog.write(level === 'love' ? 'info' : level, guild ? `[${guild}] ${text}` : text)
    emit()
  }

  const botOf = (botId: string): PersistBot => {
    if (!store.bots[botId]) store.bots[botId] = emptyBot()
    return store.bots[botId]
  }
  const cfgOf = (botId: string, guildId: string): SvmGuildConfig => {
    const b = botOf(botId)
    return b.guilds[guildId] ?? SVM_DEFAULT_CONFIG(guildId)
  }

  // ---- public state ---------------------------------------------------------
  const publicBot = (b: { id: string; label: string; botName: string | null; botAvatar: string | null }): SvmBot => {
    const ls = linkByBot.get(b.id)
    return {
      id: b.id,
      label: b.label,
      botName: b.botName,
      botAvatar: b.botAvatar,
      link: store.running ? ls?.link ?? 'connecting' : 'offline',
      detail: ls?.detail ?? null,
      guildCount: guildsByBot.get(b.id)?.length ?? 0
    }
  }

  const state = (): SvmState => {
    const vault = listBots()
    if (!currentBotId && vault.length) currentBotId = vault[0].id
    const cur = currentBotId
    const guilds: SvmGuild[] = cur
      ? (guildsByBot.get(cur) ?? []).map((g) => ({ id: g.id, name: g.name, icon: iconUrl(g.id, g.icon), memberCount: g.memberCount }))
      : []
    const configs: SvmGuildConfig[] = cur ? Object.values(botOf(cur).guilds) : []
    return {
      running: store.running,
      encryptionOk: true,
      bots: vault.map(publicBot),
      currentBotId: cur,
      guilds,
      configs,
      logs: logs.slice(-300)
    }
  }

  const emit = (): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(SVM.event, state())
    botRegistry.touch()
  }

  // ---- Discord REST ---------------------------------------------------------
  const rest = async (botId: string, path: string, init?: { method?: string; body?: unknown; reason?: string }): Promise<Response | null> => {
    const token = revealBot(botId)
    if (!token) return null
    const headers: Record<string, string> = { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' }
    if (init?.reason) headers['X-Audit-Log-Reason'] = encodeURIComponent(init.reason.slice(0, 400))
    return fetch(`${DISCORD_API}${path}`, {
      method: init?.method ?? 'GET',
      headers,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined
    })
  }

  const reply = async (botId: string, channelId: string, content: string): Promise<void> => {
    try {
      await rest(botId, `/channels/${channelId}/messages`, { method: 'POST', body: { content: content.slice(0, 1900), allowed_mentions: { parse: [] } } })
    } catch {
      /* ignore */
    }
  }

  // Fetch owner + roles for a guild once, so permissions can be resolved.
  const ensureGuildMeta = async (botId: string, guildId: string): Promise<void> => {
    const key = `${botId}:${guildId}`
    if (rolesByGuild.has(key) && ownerByGuild.has(key)) return
    try {
      const gr = await rest(botId, `/guilds/${guildId}`)
      if (gr && gr.ok) {
        const g = (await gr.json()) as { owner_id?: string }
        if (g.owner_id) ownerByGuild.set(key, g.owner_id)
      }
      const rr = await rest(botId, `/guilds/${guildId}/roles`)
      if (rr && rr.ok) {
        const roles = (await rr.json()) as { id: string; name: string; permissions: string; managed: boolean; position: number }[]
        const map = new Map<string, RoleMeta>()
        for (const r of roles) map.set(r.id, { id: r.id, name: r.name, perms: BigInt(r.permissions || '0'), managed: !!r.managed, position: r.position })
        rolesByGuild.set(key, map)
      }
    } catch {
      /* leave uncached; permission check will be conservative */
    }
  }

  const canModerate = (botId: string, guildId: string, m: BotMessage): boolean => {
    const key = `${botId}:${guildId}`
    if (ownerByGuild.get(key) === m.authorId) return true
    const cfg = cfgOf(botId, guildId)
    if (m.memberRoleIds.some((r) => cfg.modRoleIds.includes(r))) return true
    const roles = rolesByGuild.get(key)
    if (roles) {
      for (const rid of [...m.memberRoleIds, guildId]) {
        const rm = roles.get(rid)
        if (rm && (rm.perms & PERM_ADMIN) === PERM_ADMIN) return true
      }
    }
    return false
  }

  const resolveRole = (botId: string, guildId: string, token: string): RoleMeta | null => {
    const roles = rolesByGuild.get(`${botId}:${guildId}`)
    if (!roles) return null
    const mention = /<@&(\d+)>/.exec(token)
    if (mention) return roles.get(mention[1]) ?? null
    if (/^\d{15,25}$/.test(token)) return roles.get(token) ?? null
    const low = token.trim().toLowerCase()
    for (const r of roles.values()) if (r.name.toLowerCase() === low) return r
    return null
  }

  // ---- sanctions casier -----------------------------------------------------
  const addSanction = (botId: string, guildId: string, s: Omit<SvmSanction, 'id' | 'at'>): void => {
    const b = botOf(botId)
    if (!b.sanctions[guildId]) b.sanctions[guildId] = {}
    const list = b.sanctions[guildId][s.targetId] ?? []
    list.push({ ...s, id: randomUUID(), at: Date.now() })
    b.sanctions[guildId][s.targetId] = list.slice(-100)
    persist()
  }
  const sanctionsOf = (botId: string, guildId: string, userId: string): SvmSanction[] => botOf(botId).sanctions[guildId]?.[userId] ?? []

  const logSanction = async (botId: string, guildId: string, guildName: string | null, cfg: SvmGuildConfig, kind: SvmSanctionKind, targetId: string, modId: string, modName: string, reason: string | null): Promise<void> => {
    addSanction(botId, guildId, { kind, targetId, targetName: targetId, modId, modName, reason })
    log('ok', `${kind} ${targetId}${reason ? ` — ${reason}` : ''} (par ${modName})`, guildName)
    if (cfg.logChannelId) {
      await reply(botId, cfg.logChannelId, `🛡️ **${kind.toUpperCase()}** <@${targetId}> par <@${modId}>${reason ? ` — ${reason}` : ''}`)
    }
  }

  // ---- command handling -----------------------------------------------------
  const HELP = [
    '**Modération** — préfixe configurable',
    '`clear <n> [membre]` · `warn <membre> [raison]`',
    '`mute/tempmute/unmute <membre> [durée] [raison]`',
    '`kick/ban/tempban/unban <membre> [durée] [raison]`',
    '`addrole/delrole <membre> <rôle>` · `derank <membre>`',
    '`lock/unlock [salon]`',
    '`sanctions <membre>` · `del sanction <membre> <n>` · `clear sanction <membre>`'
  ].join('\n')

  const handleMessage = async (botId: string, m: BotMessage): Promise<void> => {
    if (m.authorBot || !m.guildId) return
    const guildId = m.guildId
    const cfg = cfgOf(botId, guildId)
    if (!cfg.enabled) return
    if (!m.content.startsWith(cfg.prefix)) return
    const body = m.content.slice(cfg.prefix.length).trim()
    if (!body) return
    const tokens = body.split(/\s+/)
    let cmd = tokens[0].toLowerCase()
    let rest0 = tokens.slice(1)
    // two-word commands
    if (cmd === 'del' && rest0[0]?.toLowerCase() === 'sanction') {
      cmd = 'delsanction'
      rest0 = rest0.slice(1)
    } else if (cmd === 'clear' && rest0[0]?.toLowerCase() === 'sanction') {
      cmd = 'clearsanction'
      rest0 = rest0.slice(1)
    }

    const guildName = guildsByBot.get(botId)?.find((g) => g.id === guildId)?.name ?? null

    if (cmd === 'help') {
      await reply(botId, m.channelId, HELP)
      return
    }

    await ensureGuildMeta(botId, guildId)
    if (!canModerate(botId, guildId, m)) {
      await reply(botId, m.channelId, '⛔ Tu n’as pas la permission.')
      return
    }

    const argStr = rest0.join(' ')
    const modName = m.authorName
    const modId = m.authorId

    try {
      switch (cmd) {
        case 'clear': {
          const n = Math.min(Math.max(1, parseInt(rest0[0] || '0', 10) || 0), cfg.clearLimit, 100)
          if (!n) return void (await reply(botId, m.channelId, 'Usage : `clear <nombre> [membre]`'))
          const filterId = parseTargets(rest0.slice(1).join(' '))[0] ?? null
          const mr = await rest(botId, `/channels/${m.channelId}/messages?limit=${Math.min(n + 1, 100)}`)
          if (!mr || !mr.ok) return void (await reply(botId, m.channelId, '❌ Lecture des messages impossible.'))
          const msgs = (await mr.json()) as { id: string; author?: { id: string }; timestamp: string }[]
          const cutoff = Date.now() - 14 * 86_400_000
          const ids = msgs
            .filter((x) => x.id !== m.id && (!filterId || x.author?.id === filterId) && new Date(x.timestamp).getTime() > cutoff)
            .slice(0, n)
            .map((x) => x.id)
          if (ids.length >= 2) await rest(botId, `/channels/${m.channelId}/messages/bulk-delete`, { method: 'POST', body: { messages: ids } })
          else if (ids.length === 1) await rest(botId, `/channels/${m.channelId}/messages/${ids[0]}`, { method: 'DELETE' })
          await rest(botId, `/channels/${m.channelId}/messages/${m.id}`, { method: 'DELETE' })
          log('ok', `${ids.length} message(s) supprimé(s)`, guildName)
          break
        }
        case 'warn': {
          const t = parseTargets(argStr)
          if (!t.length) return void (await reply(botId, m.channelId, 'Usage : `warn <membre> [raison]`'))
          const reason = argStr.replace(/<@!?\d+>|,,|\d{15,25}/g, '').trim() || null
          for (const uid of t) await logSanction(botId, guildId, guildName, cfg, 'warn', uid, modId, modName, reason)
          await reply(botId, m.channelId, `⚠️ ${t.length} warn(s) donné(s).`)
          break
        }
        case 'kick':
        case 'ban':
        case 'mute':
        case 'tempmute':
        case 'tempban':
        case 'unmute':
        case 'unban': {
          const t = parseTargets(argStr)
          if (!t.length) return void (await reply(botId, m.channelId, `Usage : \`${cmd} <membre> ...\``))
          let dur: number | null = null
          let rest1 = argStr
          if (cmd === 'tempmute' || cmd === 'tempban') {
            const dtok = rest0.find((x) => parseDuration(x))
            dur = dtok ? parseDuration(dtok) : null
            if (!dur) return void (await reply(botId, m.channelId, 'Durée invalide (ex: 10m, 2h, 1d).'))
            rest1 = rest1.replace(dtok as string, '')
          }
          const reason = rest1.replace(/<@!?\d+>|,,|\d{15,25}/g, '').trim() || null
          for (const uid of t) {
            if (cmd === 'kick') {
              const r = await rest(botId, `/guilds/${guildId}/members/${uid}`, { method: 'DELETE', reason: reason ?? undefined })
              if (r && r.ok) await logSanction(botId, guildId, guildName, cfg, 'kick', uid, modId, modName, reason)
              else log('warn', `kick ${uid} échoué (${r?.status ?? '?'})`, guildName)
            } else if (cmd === 'ban' || cmd === 'tempban') {
              const r = await rest(botId, `/guilds/${guildId}/bans/${uid}`, { method: 'PUT', body: { delete_message_seconds: 0 }, reason: reason ?? undefined })
              if (r && r.ok) {
                await logSanction(botId, guildId, guildName, cfg, 'ban', uid, modId, modName, reason)
                if (cmd === 'tempban' && dur) setTimeout(() => void rest(botId, `/guilds/${guildId}/bans/${uid}`, { method: 'DELETE', reason: 'tempban expiré' }), dur)
              } else log('warn', `ban ${uid} échoué (${r?.status ?? '?'})`, guildName)
            } else if (cmd === 'unban') {
              const r = await rest(botId, `/guilds/${guildId}/bans/${uid}`, { method: 'DELETE', reason: reason ?? undefined })
              if (r && r.ok) await logSanction(botId, guildId, guildName, cfg, 'unban', uid, modId, modName, reason)
            } else if (cmd === 'mute' || cmd === 'tempmute') {
              const ms = cmd === 'tempmute' && dur ? Math.min(dur, MAX_TIMEOUT_MS) : MAX_TIMEOUT_MS
              if (cfg.useTimeout || !cfg.muteRoleId) {
                const until = new Date(Date.now() + ms).toISOString()
                const r = await rest(botId, `/guilds/${guildId}/members/${uid}`, { method: 'PATCH', body: { communication_disabled_until: until }, reason: reason ?? undefined })
                if (r && r.ok) await logSanction(botId, guildId, guildName, cfg, 'mute', uid, modId, modName, reason)
                else log('warn', `mute ${uid} échoué (${r?.status ?? '?'})`, guildName)
              } else {
                const r = await rest(botId, `/guilds/${guildId}/members/${uid}/roles/${cfg.muteRoleId}`, { method: 'PUT', reason: reason ?? undefined })
                if (r && r.ok) {
                  await logSanction(botId, guildId, guildName, cfg, 'mute', uid, modId, modName, reason)
                  if (cmd === 'tempmute' && dur) setTimeout(() => void rest(botId, `/guilds/${guildId}/members/${uid}/roles/${cfg.muteRoleId}`, { method: 'DELETE', reason: 'tempmute expiré' }), dur)
                }
              }
            } else if (cmd === 'unmute') {
              if (cfg.useTimeout || !cfg.muteRoleId) await rest(botId, `/guilds/${guildId}/members/${uid}`, { method: 'PATCH', body: { communication_disabled_until: null }, reason: reason ?? undefined })
              else await rest(botId, `/guilds/${guildId}/members/${uid}/roles/${cfg.muteRoleId}`, { method: 'DELETE', reason: reason ?? undefined })
              await logSanction(botId, guildId, guildName, cfg, 'unmute', uid, modId, modName, reason)
            }
          }
          await reply(botId, m.channelId, `✅ ${cmd} appliqué à ${t.length} membre(s).`)
          break
        }
        case 'addrole':
        case 'delrole': {
          const t = parseTargets(argStr)
          const roleTok = rest0[rest0.length - 1]
          const role = resolveRole(botId, guildId, roleTok || '')
          if (!t.length || !role) return void (await reply(botId, m.channelId, `Usage : \`${cmd} <membre> <rôle>\``))
          for (const uid of t) await rest(botId, `/guilds/${guildId}/members/${uid}/roles/${role.id}`, { method: cmd === 'addrole' ? 'PUT' : 'DELETE', reason: `${cmd} par ${modName}` })
          log('ok', `${cmd} ${role.name} → ${t.length} membre(s)`, guildName)
          await reply(botId, m.channelId, `✅ ${cmd === 'addrole' ? 'Rôle ajouté' : 'Rôle retiré'}.`)
          break
        }
        case 'derank': {
          const t = parseTargets(argStr)
          if (!t.length) return void (await reply(botId, m.channelId, 'Usage : `derank <membre>`'))
          for (const uid of t) {
            const mr = await rest(botId, `/guilds/${guildId}/members/${uid}`)
            if (!mr || !mr.ok) continue
            const mem = (await mr.json()) as { roles: string[] }
            const roles = rolesByGuild.get(`${botId}:${guildId}`)
            const keep = mem.roles.filter((rid) => roles?.get(rid)?.managed)
            await rest(botId, `/guilds/${guildId}/members/${uid}`, { method: 'PATCH', body: { roles: keep }, reason: `derank par ${modName}` })
          }
          log('ok', `derank → ${t.length} membre(s)`, guildName)
          await reply(botId, m.channelId, `✅ Derank appliqué.`)
          break
        }
        case 'lock':
        case 'unlock': {
          const chId = parseTargets(argStr).length ? (/(\d{15,25})/.exec(argStr)?.[1] ?? m.channelId) : m.channelId
          await rest(botId, `/channels/${chId}/permissions/${guildId}`, {
            method: 'PUT',
            body: { type: 0, deny: cmd === 'lock' ? SEND_MESSAGES.toString() : '0', allow: '0' },
            reason: `${cmd} par ${modName}`
          })
          log('ok', `${cmd} salon ${chId}`, guildName)
          await reply(botId, m.channelId, cmd === 'lock' ? '🔒 Salon fermé.' : '🔓 Salon ouvert.')
          break
        }
        case 'sanctions': {
          const uid = parseTargets(argStr)[0]
          if (!uid) return void (await reply(botId, m.channelId, 'Usage : `sanctions <membre>`'))
          const list = sanctionsOf(botId, guildId, uid)
          if (!list.length) return void (await reply(botId, m.channelId, 'Aucune sanction.'))
          const lines = list.slice(-15).map((s, i) => `\`${i + 1}\` ${s.kind}${s.reason ? ` — ${s.reason}` : ''} · <t:${Math.floor(s.at / 1000)}:R>`)
          await reply(botId, m.channelId, `📒 Sanctions de <@${uid}> (${list.length}) :\n${lines.join('\n')}`)
          break
        }
        case 'delsanction': {
          const uid = parseTargets(argStr)[0]
          const idx = parseInt(rest0[rest0.length - 1] || '0', 10)
          const list = uid ? sanctionsOf(botId, guildId, uid) : []
          if (!uid || !idx || idx > list.length) return void (await reply(botId, m.channelId, 'Usage : `del sanction <membre> <n>`'))
          list.splice(idx - 1, 1)
          persist()
          await reply(botId, m.channelId, '✅ Sanction supprimée.')
          break
        }
        case 'clearsanction': {
          const uid = parseTargets(argStr)[0]
          if (!uid) return void (await reply(botId, m.channelId, 'Usage : `clear sanction <membre>`'))
          const b = botOf(botId)
          if (b.sanctions[guildId]) delete b.sanctions[guildId][uid]
          persist()
          await reply(botId, m.channelId, '✅ Casier vidé.')
          break
        }
        default:
          // unknown command: stay silent (another module or the prefix may differ)
          break
      }
    } catch (e) {
      log('error', `${cmd} : ${(e as Error).message}`, guildName)
    }
  }

  // ---- gateway wiring --------------------------------------------------------
  const acquire = (botId: string): void => {
    const token = revealBot(botId)
    if (!token) return
    if (!linkByBot.has(botId)) linkByBot.set(botId, { link: 'connecting', detail: null })
    connected.add(botId)
    botHub.acquire(botId, 'servermod', token, INTENTS, {
      onReady: (self) => log('ok', `bot connecté : ${self.username}`),
      onGuilds: (guilds) => {
        guildsByBot.set(botId, guilds)
        emit()
      },
      onMessage: (msg) => void handleMessage(botId, msg),
      onStatus: (link, detail) => {
        linkByBot.set(botId, { link: bhLink(link), detail: detail ?? null })
        if (detail === 'intents-privilegies-desactives') log('error', 'Active les intents « Message Content » et « Server Members » dans le portail développeur Discord', null)
        emit()
      }
    })
  }

  const startAll = (): void => {
    for (const b of listBots()) acquire(b.id)
  }
  const stopAll = (): void => {
    for (const botId of connected) botHub.release(botId, 'servermod')
    connected.clear()
    linkByBot.clear()
  }

  const startRunning = (): void => {
    store.running = true
    persist()
    startAll()
    log('info', 'modération démarrée')
    emit()
  }
  const stopRunning = (): void => {
    store.running = false
    persist()
    stopAll()
    log('info', 'modération arrêtée')
    emit()
  }

  const featureLink = (): BhLink => {
    if (!store.running) return 'offline'
    const vals = Array.from(linkByBot.values())
    if (vals.some((v) => v.link === 'live')) return 'live'
    if (vals.some((v) => v.link === 'connecting')) return 'connecting'
    return 'live'
  }

  botRegistry.register({
    id: 'servermod',
    nameKey: 'mod.servermod.name',
    get: () => ({ id: 'servermod', nameKey: 'mod.servermod.name', enabled: store.running, link: featureLink(), detail: null }),
    setEnabled: (on: boolean) => (on ? startRunning() : stopRunning())
  })

  // ---- IPC -------------------------------------------------------------------
  ipcMain.handle(SVM.getState, () => state())

  ipcMain.handle(SVM.setBot, (_e, botId: string) => {
    if (listBots().some((b) => b.id === String(botId))) currentBotId = String(botId)
    return state()
  })

  ipcMain.handle(SVM.addBot, async (_e, label: string, token: string): Promise<SvmResult> => {
    const r = await addBotValidated(String(label ?? ''), String(token ?? ''))
    if (r.ok && r.bot) {
      currentBotId = r.bot.id
      if (store.running) acquire(r.bot.id)
      log('ok', `bot ajouté : ${r.bot.botName ?? r.bot.label}`)
      emit()
      return { ok: true, bot: publicBot(r.bot) }
    }
    return { ok: false, error: r.error }
  })

  ipcMain.handle(SVM.removeBot, (_e, botId: string) => {
    const id = String(botId)
    if (connected.has(id)) {
      botHub.release(id, 'servermod')
      connected.delete(id)
    }
    linkByBot.delete(id)
    guildsByBot.delete(id)
    delete store.bots[id]
    persist()
    vaultRemoveBot(id)
    if (currentBotId === id) currentBotId = listBots()[0]?.id ?? null
    emit()
    return state()
  })

  ipcMain.handle(SVM.setGuildConfig, (_e, botId: string, guildId: string, patch: Partial<SvmGuildConfig>) => {
    const b = botOf(String(botId))
    const base = b.guilds[String(guildId)] ?? SVM_DEFAULT_CONFIG(String(guildId))
    b.guilds[String(guildId)] = { ...base, ...patch, guildId: String(guildId) }
    persist()
    emit()
    return state()
  })

  ipcMain.handle(SVM.listRoles, async (_e, botId: string, guildId: string): Promise<SvmOption[]> => {
    await ensureGuildMeta(String(botId), String(guildId))
    const roles = rolesByGuild.get(`${botId}:${guildId}`)
    if (!roles) return []
    return Array.from(roles.values())
      .filter((r) => r.id !== String(guildId))
      .sort((a, b) => b.position - a.position)
      .map((r) => ({ id: r.id, name: r.name }))
  })

  ipcMain.handle(SVM.listChannels, async (_e, botId: string, guildId: string): Promise<SvmOption[]> => {
    const r = await rest(String(botId), `/guilds/${guildId}/channels`)
    if (!r || !r.ok) return []
    const chans = (await r.json()) as { id: string; name: string; type: number }[]
    return chans.filter((c) => c.type === 0 || c.type === 5).map((c) => ({ id: c.id, name: c.name }))
  })

  ipcMain.handle(SVM.getSanctions, (_e, botId: string, guildId: string, userId: string): SvmSanction[] => sanctionsOf(String(botId), String(guildId), String(userId)))

  ipcMain.handle(SVM.start, () => {
    startRunning()
    return state()
  })
  ipcMain.handle(SVM.stop, () => {
    stopRunning()
    return state()
  })
  ipcMain.handle(SVM.clearLogs, () => {
    logs = []
    emit()
    return state()
  })

  // Resume if it was running last session.
  if (store.running) startAll()

  return () => {
    stopAll()
    botRegistry.unregister('servermod')
    ipcMain.removeHandler(SVM.getState)
    ipcMain.removeHandler(SVM.setBot)
    ipcMain.removeHandler(SVM.addBot)
    ipcMain.removeHandler(SVM.removeBot)
    ipcMain.removeHandler(SVM.setGuildConfig)
    ipcMain.removeHandler(SVM.listRoles)
    ipcMain.removeHandler(SVM.listChannels)
    ipcMain.removeHandler(SVM.getSanctions)
    ipcMain.removeHandler(SVM.start)
    ipcMain.removeHandler(SVM.stop)
    ipcMain.removeHandler(SVM.clearLogs)
  }
}
