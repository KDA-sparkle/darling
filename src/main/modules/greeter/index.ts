import { app, BrowserWindow, ipcMain, safeStorage } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  GR,
  GR_DEFAULT_MESSAGES,
  renderWelcome,
  type GrBot,
  type GrGuildChannels,
  type GrLog,
  type GrState,
  type GrWelcome
} from '@shared/greeter'
import { startBotGateway, type BotGateway, type GuildInfo, type MemberAdd } from './gateway'
import { moduleLog } from '../../logging'

const DISCORD_API = 'https://discord.com/api/v10'

// ----------------------------------------------------------------- disk shape
interface StoredBot {
  id: string
  label: string
  botName: string | null
  botAvatar: string | null
  createdAt: number
  enc: string
}
interface Store {
  bots: StoredBot[]
  welcomes: GrWelcome[]
  running: boolean
}

function emptyStore(): Store {
  return { bots: [], welcomes: [], running: false }
}

const encOk = (): boolean => {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}
const encStr = (s: string): string => safeStorage.encryptString(s).toString('base64')
const decStr = (b64: string): string | null => {
  try {
    return safeStorage.decryptString(Buffer.from(b64, 'base64'))
  } catch {
    return null
  }
}

const iconUrl = (guildId: string, icon: string | null): string | null =>
  icon ? `https://cdn.discordapp.com/icons/${guildId}/${icon}.png?size=32` : null

export function setupGreeter(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'greeter')
  const storePath = join(dir, 'store.json')

  const load = (): Store => {
    try {
      return { ...emptyStore(), ...(JSON.parse(readFileSync(storePath, 'utf8')) as Store) }
    } catch {
      return emptyStore()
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

  let logs: GrLog[] = []
  // botId → live gateway connection (only while running).
  const gateways = new Map<string, BotGateway>()
  // botId → link state + guild list from its gateway.
  const linkState = new Map<string, { link: GrBot['link']; detail: string | null }>()
  const botGuilds = new Map<string, GuildInfo[]>()

  // ----------------------------------------------------------------- state
  const publicBot = (b: StoredBot): GrBot => {
    const ls = linkState.get(b.id)
    return {
      id: b.id,
      label: b.label,
      botName: b.botName,
      botAvatar: b.botAvatar,
      createdAt: b.createdAt,
      link: store.running ? ls?.link ?? 'connecting' : 'offline',
      detail: ls?.detail ?? null
    }
  }

  const state = (): GrState => ({
    encryptionOk: encOk(),
    bots: store.bots.map(publicBot),
    welcomes: store.welcomes,
    running: store.running,
    logs: logs.slice(-300)
  })

  const emit = (): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(GR.event, state())
  }
  const flog = moduleLog('greeter')
  const log = (level: string, text: string, guild: string | null = null): void => {
    logs.push({ level, text, guild, at: Date.now() })
    if (logs.length > 400) logs = logs.slice(-300)
    flog.write(level, guild ? `[${guild}] ${text}` : text)
    emit()
  }

  // --------------------------------------------------------------- Discord REST
  const discord = async (
    botToken: string,
    path: string,
    init?: { method?: string; body?: unknown }
  ): Promise<Response> =>
    fetch(`${DISCORD_API}${path}`, {
      method: init?.method ?? 'GET',
      headers: { Authorization: `Bot ${botToken}`, 'Content-Type': 'application/json' },
      body: init?.body ? JSON.stringify(init.body) : undefined
    })

  const botTokenOf = (botId: string): string | null => {
    const b = store.bots.find((x) => x.id === botId)
    return b ? decStr(b.enc) : null
  }

  // --------------------------------------------------------------- greeting
  const greet = async (w: GrWelcome, m: MemberAdd): Promise<void> => {
    if (!w.enabled) return
    const token = botTokenOf(w.botId)
    if (!token) {
      log('error', 'Bot introuvable ou token illisible', w.guildName)
      return
    }
    const pool = w.messages.filter((s) => s.trim())
    const tpl = pool.length ? pool[Math.floor(Math.random() * pool.length)] : GR_DEFAULT_MESSAGES[0]
    const content = renderWelcome(tpl, {
      user: m.globalName || m.username,
      mention: `<@${m.userId}>`,
      server: w.guildName,
      count: m.memberCount ?? '—'
    })
    w.lastJoinName = m.globalName || m.username
    w.lastSentAt = Date.now()
    w.joinCount += 1
    w.lastError = null
    let sent = 0
    for (const channelId of w.channelIds) {
      try {
        const r = await discord(token, `/channels/${channelId}/messages`, {
          method: 'POST',
          body: {
            content: content.trim(),
            allowed_mentions: w.pingUser ? { users: [m.userId] } : { parse: [] }
          }
        })
        if (r.ok) {
          sent++
          if (w.autoDeleteSec > 0) {
            const msg = (await r.json()) as { id: string }
            const chan = channelId
            setTimeout(
              () => {
                void discord(token, `/channels/${chan}/messages/${msg.id}`, { method: 'DELETE' })
              },
              Math.min(w.autoDeleteSec, 86400) * 1000
            )
          }
        } else {
          w.lastError = `HTTP ${r.status}`
          log('warn', `salon ${channelId} → HTTP ${r.status}`, w.guildName)
        }
      } catch (e) {
        w.lastError = (e as Error).message
        log('error', `salon ${channelId} : ${(e as Error).message}`, w.guildName)
      }
    }
    if (sent) log('love', `bienvenue à ${w.lastJoinName} (${sent} salon·s)`, w.guildName)
    persist()
    emit()
  }

  const onMemberAdd = (botId: string) => (m: MemberAdd): void => {
    const matches = store.welcomes.filter(
      (w) => w.enabled && w.botId === botId && w.guildId === m.guildId
    )
    for (const w of matches) void greet(w, m)
  }

  // --------------------------------------------------------------- gateways
  const stopGateways = (): void => {
    for (const g of gateways.values()) g.stop()
    gateways.clear()
  }

  const startGateways = (): void => {
    stopGateways()
    // Only connect bots that have at least one enabled welcome rule.
    const needed = new Set(store.welcomes.filter((w) => w.enabled).map((w) => w.botId))
    for (const botId of needed) {
      const token = botTokenOf(botId)
      if (!token) continue
      linkState.set(botId, { link: 'connecting', detail: null })
      const gw = startBotGateway(token, {
        onReady: (self) => log('ok', `bot connecté : ${self.username}`),
        onGuilds: (guilds) => {
          botGuilds.set(botId, guilds)
        },
        onMemberAdd: onMemberAdd(botId),
        onStatus: (link, detail) => {
          linkState.set(botId, { link, detail: detail ?? null })
          if (detail === 'intents-privilegies-desactives') {
            log(
              'error',
              'Intent « Server Members » désactivé — active-le dans le portail développeur Discord',
              null
            )
          }
          emit()
        }
      })
      gateways.set(botId, gw)
    }
  }

  // --------------------------------------------------------------- handlers
  ipcMain.handle(GR.getState, () => state())

  ipcMain.handle(GR.addBot, async (_e, label: string, token: string) => {
    if (!encOk()) return { ok: false, error: 'encryption-unavailable' }
    const clean = (token ?? '').trim()
    if (!clean) return { ok: false, error: 'empty-token' }
    try {
      const r = await discord(clean, '/users/@me')
      if (!r.ok) return { ok: false, error: `invalid-token-${r.status}` }
      const u = (await r.json()) as { id: string; username: string; avatar: string | null }
      const bot: StoredBot = {
        id: randomUUID(),
        label: (label ?? '').trim() || u.username,
        botName: u.username,
        botAvatar: u.avatar
          ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64`
          : null,
        createdAt: Date.now(),
        enc: encStr(clean)
      }
      store.bots.push(bot)
      persist()
      log('ok', `bot ajouté : ${bot.botName}`)
      emit()
      return { ok: true, bot: publicBot(bot) }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle(GR.removeBot, (_e, id: string) => {
    store.bots = store.bots.filter((b) => b.id !== id)
    store.welcomes = store.welcomes.filter((w) => w.botId !== id)
    gateways.get(id)?.stop()
    gateways.delete(id)
    linkState.delete(id)
    botGuilds.delete(id)
    persist()
    if (store.running) startGateways()
    emit()
    return state()
  })

  ipcMain.handle(GR.listGuilds, async (_e, botId: string): Promise<GrGuildChannels[]> => {
    const token = botTokenOf(botId)
    if (!token) return []
    try {
      const gr = await discord(token, '/users/@me/guilds')
      if (!gr.ok) return []
      const guilds = (await gr.json()) as { id: string; name: string; icon: string | null }[]
      // Member counts, if the gateway has them.
      const live = botGuilds.get(botId)
      const countOf = (id: string): number | null =>
        live?.find((g) => g.id === id)?.memberCount ?? null
      const out: GrGuildChannels[] = []
      for (const g of guilds) {
        try {
          const cr = await discord(token, `/guilds/${g.id}/channels`)
          if (!cr.ok) continue
          const chans = (await cr.json()) as { id: string; name: string; type: number }[]
          out.push({
            guildId: g.id,
            guildName: g.name,
            guildIcon: iconUrl(g.id, g.icon),
            memberCount: countOf(g.id),
            channels: chans
              .filter((c) => c.type === 0 || c.type === 5)
              .map((c) => ({ id: c.id, name: c.name }))
          })
        } catch {
          /* skip guild */
        }
      }
      return out
    } catch {
      return []
    }
  })

  ipcMain.handle(GR.saveWelcome, (_e, data: Partial<GrWelcome>): GrWelcome => {
    const existing = data.id ? store.welcomes.find((w) => w.id === data.id) : null
    if (existing) {
      Object.assign(existing, {
        botId: data.botId ?? existing.botId,
        guildId: data.guildId ?? existing.guildId,
        guildName: data.guildName ?? existing.guildName,
        channelIds: data.channelIds ?? existing.channelIds,
        messages: data.messages ?? existing.messages,
        pingUser: data.pingUser ?? existing.pingUser,
        autoDeleteSec: data.autoDeleteSec ?? existing.autoDeleteSec,
        enabled: data.enabled ?? existing.enabled
      })
      persist()
      if (store.running) startGateways()
      emit()
      return existing
    }
    const w: GrWelcome = {
      id: randomUUID(),
      botId: data.botId ?? '',
      guildId: data.guildId ?? '',
      guildName: data.guildName ?? '',
      channelIds: data.channelIds ?? [],
      messages: data.messages?.length ? data.messages : [...GR_DEFAULT_MESSAGES],
      pingUser: data.pingUser ?? true,
      autoDeleteSec: data.autoDeleteSec ?? 0,
      enabled: data.enabled ?? true,
      lastJoinName: null,
      lastSentAt: null,
      joinCount: 0,
      lastError: null
    }
    store.welcomes.push(w)
    persist()
    if (store.running) startGateways()
    emit()
    return w
  })

  ipcMain.handle(GR.removeWelcome, (_e, id: string) => {
    store.welcomes = store.welcomes.filter((w) => w.id !== id)
    persist()
    if (store.running) startGateways()
    emit()
    return state()
  })

  ipcMain.handle(GR.toggleWelcome, (_e, id: string, enabled: boolean) => {
    const w = store.welcomes.find((x) => x.id === id)
    if (w) {
      w.enabled = enabled
      persist()
      if (store.running) startGateways()
      emit()
    }
    return state()
  })

  ipcMain.handle(GR.testWelcome, async (_e, id: string) => {
    const w = store.welcomes.find((x) => x.id === id)
    if (!w) return { ok: false, error: 'not-found' }
    const token = botTokenOf(w.botId)
    if (!token) return { ok: false, error: 'bot-missing' }
    // Resolve the bot's own id so the test ping targets the bot itself.
    let selfId = '0'
    try {
      const me = await discord(token, '/users/@me')
      if (me.ok) selfId = ((await me.json()) as { id: string }).id
    } catch {
      /* fall through with placeholder */
    }
    try {
      await greet(w, {
        guildId: w.guildId,
        userId: selfId,
        username: 'Testeur',
        globalName: 'Testeur',
        memberCount: null
      })
      return { ok: true }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle(GR.start, () => {
    store.running = true
    persist()
    startGateways()
    log('info', 'surveillance des arrivées démarrée')
    emit()
    return state()
  })

  ipcMain.handle(GR.stop, () => {
    store.running = false
    persist()
    stopGateways()
    linkState.clear()
    log('info', 'surveillance arrêtée')
    emit()
    return state()
  })

  ipcMain.handle(GR.clearLogs, () => {
    logs = []
    emit()
    return state()
  })

  // Resume monitoring if it was running in a previous session.
  if (store.running) startGateways()

  return () => {
    stopGateways()
    ipcMain.removeHandler(GR.getState)
    ipcMain.removeHandler(GR.addBot)
    ipcMain.removeHandler(GR.removeBot)
    ipcMain.removeHandler(GR.listGuilds)
    ipcMain.removeHandler(GR.saveWelcome)
    ipcMain.removeHandler(GR.removeWelcome)
    ipcMain.removeHandler(GR.toggleWelcome)
    ipcMain.removeHandler(GR.testWelcome)
    ipcMain.removeHandler(GR.start)
    ipcMain.removeHandler(GR.stop)
    ipcMain.removeHandler(GR.clearLogs)
  }
}
