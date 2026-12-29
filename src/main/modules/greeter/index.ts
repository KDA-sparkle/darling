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
import type { BhLink } from '@shared/bots'
import { botHub, type BotGuildInfo, type BotLink, type BotMemberAdd } from '../../bots/hub'
import { botRegistry } from '../../bots/registry'
import { botModule, botRuns, botSwitchOn, turnBot, type BotSwitches } from '@shared/botmodules'
import { onBotRemoved, addBotValidated, importLegacyBots, listBots, revealBot, removeBot as vaultRemoveBot } from '../../bots/vault'
import { moduleLog } from '../../logging'
import { notifyLog } from '../notifications'
import { documentFile, parseObject } from '../../vaultFile'

const DISCORD_API = 'https://discord.com/api/v10'

// GUILDS (1<<0) | GUILD_MEMBERS (1<<1). GUILD_MEMBERS is privileged and must be
// enabled in the application's settings on the Discord developer portal.
const INTENTS = (1 << 0) | (1 << 1)

// Greeter owns only its welcome rules now; bot tokens live in the shared vault,
// shared with the Bot Hub and any other bot script. `bots` may still appear in
// an older store.json: it is imported into the vault once, then dropped.
interface LegacyBot {
  id: string
  label: string
  botName: string | null
  botAvatar: string | null
  enc: string
}
interface Store {
  welcomes: GrWelcome[]
  running: boolean
  /** The Bot Hub switches, one per bot. */
  botSwitches?: BotSwitches
  botsMigrated?: boolean
  bots?: LegacyBot[]
}

function emptyStore(): Store {
  return { welcomes: [], running: false, botsMigrated: true }
}

const encOk = (): boolean => {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

// Hub link (offline|connecting|live|error) -> the Greeter row's 3-state link.
const grLink = (l: BotLink): GrBot['link'] => (l === 'error' ? 'offline' : l)

const iconUrl = (guildId: string, icon: string | null): string | null =>
  icon ? `https://cdn.discordapp.com/icons/${guildId}/${icon}.png?size=32` : null

export function setupGreeter(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'greeter')
  const storePath = join(dir, 'store.json')

  // Holds old bot tokens: never replaced when unreadable.
  const isList = (v: unknown): boolean => v === undefined || Array.isArray(v)
  const disk = documentFile<Store>(storePath, {
    name: 'greeter',
    parse: (text) => parseObject(text, (o) => isList(o.welcomes) && isList(o.bots)),
    empty: emptyStore
  })
  const load = (): Store => ({ ...emptyStore(), ...disk.load() })
  let store = load()

  const persist = (quiet?: boolean): void => {
    disk.save(store, quiet)
  }

  // One-time import of any bot stored by the old Greeter into the shared vault,
  // keeping the SAME id so existing welcome rules keep pointing at it.
  // What did not reach the vault stays here and is retried at the next launch. The
  // old list itself is the marker: old stores had no `botsMigrated` flag.
  if (Array.isArray(store.bots)) {
    const left = importLegacyBots(store.bots)
    if (left.length) store.bots = left
    else delete store.bots
    store.botsMigrated = !left.length
    persist(true) // automatic: the user changed nothing
  }

  let logs: GrLog[] = []
  // botId → live link + detail, fed by the shared gateway hub's handlers.
  const linkState = new Map<string, { link: GrBot['link']; detail: string | null }>()
  const botGuilds = new Map<string, BotGuildInfo[]>()
  // botId currently acquired through the hub by this module.
  const connected = new Set<string>()

  // ----------------------------------------------------------------- state
  const publicBot = (b: { id: string; label: string; botName: string | null; botAvatar: string | null }): GrBot => {
    const ls = linkState.get(b.id)
    return {
      id: b.id,
      label: b.label,
      botName: b.botName,
      botAvatar: b.botAvatar,
      createdAt: 0,
      link: store.running ? ls?.link ?? 'connecting' : 'offline',
      detail: ls?.detail ?? null
    }
  }

  const state = (): GrState => ({
    encryptionOk: encOk(),
    bots: listBots().map(publicBot),
    welcomes: store.welcomes,
    running: store.running,
    logs: logs.slice(-300)
  })

  const emit = (): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(GR.event, state())
    botRegistry.touch()
  }
  const flog = moduleLog('greeter')
  const log = (level: string, text: string, guild: string | null = null, guildId: string | null = null): void => {
    logs.push({ level, text, guild, at: Date.now() })
      notifyLog('greeter', level, text, guild, guildId ?? guild)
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

  const botTokenOf = (botId: string): string | null => revealBot(botId)

  // --------------------------------------------------------------- greeting
  const greet = async (w: GrWelcome, m: BotMemberAdd): Promise<void> => {
    if (!w.enabled) return
    const token = botTokenOf(w.botId)
    if (!token) {
      log('error', 'Bot introuvable ou token illisible', w.guildName, w.guildId)
      return
    }
    const pool = w.messages.filter((s) => s.trim())
    const tpl = pool.length ? pool[Math.floor(Math.random() * pool.length)] : GR_DEFAULT_MESSAGES[0]
    const content = renderWelcome(tpl, {
      user: m.globalName || m.username,
      mention: `<@${m.userId}>`,
      server: w.guildName,
      count: m.memberCount ?? '-'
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
          log('warn', `salon ${channelId} → HTTP ${r.status}`, w.guildName, w.guildId)
        }
      } catch (e) {
        w.lastError = (e as Error).message
        log('error', `salon ${channelId} : ${(e as Error).message}`, w.guildName, w.guildId)
      }
    }
    if (sent) log('love', `bienvenue à ${w.lastJoinName} (${sent} salon·s)`, w.guildName, w.guildId)
    persist()
    emit()
  }

  const onMemberAdd = (botId: string) => (m: BotMemberAdd): void => {
    const matches = store.welcomes.filter(
      (w) => w.enabled && w.botId === botId && w.guildId === m.guildId && botRuns(store.botSwitches, botId)
    )
    for (const w of matches) void greet(w, m)
  }

  // --------------------------------------------------------------- gateways (hub)
  const stopGateways = (): void => {
    for (const botId of connected) botHub.release(botId, 'greeter')
    connected.clear()
    linkState.clear()
  }

  const startGateways = (): void => {
    // Release bots no longer needed, then connect every bot with an enabled rule.
    const needed = new Set(
      store.welcomes.filter((x) => x.enabled && botRuns(store.botSwitches, x.botId)).map((x) => x.botId)
    )
    for (const botId of Array.from(connected)) {
      if (!needed.has(botId)) {
        botHub.release(botId, 'greeter')
        connected.delete(botId)
        linkState.delete(botId)
      }
    }
    for (const botId of needed) {
      const token = botTokenOf(botId)
      if (!token) continue
      if (!linkState.has(botId)) linkState.set(botId, { link: 'connecting', detail: null })
      connected.add(botId)
      botHub.acquire(botId, 'greeter', token, INTENTS, {
        onReady: (self) => log('ok', `bot connecté : ${self.username}`),
        onGuilds: (guilds) => {
          botGuilds.set(botId, guilds)
        },
        onMemberAdd: onMemberAdd(botId),
        onStatus: (link, detail) => {
          linkState.set(botId, { link: grLink(link), detail: detail ?? null })
          if (detail === 'intents-privilegies-desactives') {
            log(
              'error',
              'Intent « Server Members » désactivé, active-le dans le portail développeur Discord',
              null
            )
          }
          emit()
        }
      })
    }
  }

  // --------------------------------------------------------------- per-bot switch
  const startRunning = (): void => {
    store.running = true
    persist()
    startGateways()
    log('info', 'surveillance des arrivées démarrée')
    emit()
  }
  const stopRunning = (): void => {
    store.running = false
    persist()
    stopGateways()
    log('info', 'surveillance arrêtée')
    emit()
  }

  const hasSettings = (botId: string): boolean => store.welcomes.some((x) => x.botId === botId)

  botRegistry.register({
    id: 'greeter',
    get: () => {
      const links = Array.from(linkState.values(), (v) => v.link)
      const link = !store.running ? 'offline' : links.includes('live') || !links.includes('connecting') ? 'live' : 'connecting'
      return { enabled: store.running, link }
    },
    setEnabled: (on) => (on ? startRunning() : stopRunning()),
    of: (botId) => {
      const mine = store.welcomes.filter((x) => x.botId === botId)
      const active = mine.filter((x) => x.enabled)
      const link = connected.has(botId) ? botHub.statusOf(botId) : null
      return botModule('greeter', {
        running: store.running,
        switches: store.botSwitches,
        botId,
        configured: mine.length > 0,
        missing: !mine.length ? 'bh.need.greeter' : !active.length ? 'bh.need.paused' : null,
        error: active.length && !revealBot(botId) ? 'bh.err.token' : (active.find((x) => x.lastError)?.lastError ?? null),
        link: active.length ? (link?.link ?? 'connecting') : 'live',
        detail: link?.detail
      })
    },
    setBot: (botId, on) => {
      const wakes = listBots()
        .map((b) => b.id)
        .filter((id) => botSwitchOn(true, store.botSwitches, id, hasSettings(id)))
      const next = turnBot(store.running, store.botSwitches, botId, on, wakes)
      store.botSwitches = next.switches
      if (next.running !== store.running) return startRunning()
      persist()
      if (store.running) startGateways()
      emit()
    }
  })

  const offRemoved = onBotRemoved((botId) => {
    if (connected.delete(botId)) botHub.release(botId, 'greeter')
    linkState.delete(botId)
  })

  // --------------------------------------------------------------- handlers
  ipcMain.handle(GR.getState, () => state())

  ipcMain.handle(GR.addBot, async (_e, label: string, token: string) => {
    const r = await addBotValidated(String(label ?? ''), String(token ?? ''))
    if (r.ok && r.bot) {
      log('ok', `bot ajouté : ${r.bot.botName ?? r.bot.label}`)
      emit()
      return { ok: true, bot: publicBot(r.bot) }
    }
    return { ok: false, error: r.error }
  })

  ipcMain.handle(GR.removeBot, (_e, id: string) => {
    const botId = String(id)
    vaultRemoveBot(botId) // first: if the vault refuses, nothing else changes
    store.welcomes = store.welcomes.filter((w) => w.botId !== botId)
    if (connected.has(botId)) {
      botHub.release(botId, 'greeter')
      connected.delete(botId)
    }
    linkState.delete(botId)
    botGuilds.delete(botId)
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
      const liveGuilds = botGuilds.get(botId)
      const countOf = (id: string): number | null =>
        liveGuilds?.find((g) => g.id === id)?.memberCount ?? null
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
    startRunning()
    return state()
  })

  ipcMain.handle(GR.stop, () => {
    stopRunning()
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
    botRegistry.unregister('greeter')
    offRemoved()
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
