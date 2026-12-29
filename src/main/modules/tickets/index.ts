import { app, BrowserWindow, ipcMain, safeStorage } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  TK,
  TK_DEFAULTS,
  renderTicket,
  type TkBot,
  type TkGuildChannels,
  type TkLog,
  type TkOpenTicket,
  type TkPanel,
  type TkState
} from '@shared/tickets'
import type { BhLink } from '@shared/bots'
import {
  botHub,
  type BotGuildInfo,
  type BotInteraction,
  type BotLink
} from '../../bots/hub'
import { botRegistry } from '../../bots/registry'
import { botModule, botRuns, botSwitchOn, turnBot, type BotSwitches } from '@shared/botmodules'
import { onBotRemoved, addBotValidated, importLegacyBots, listBots, revealBot, removeBot as vaultRemoveBot } from '../../bots/vault'
import { moduleLog } from '../../logging'
import { notifyLog } from '../notifications'
import { documentFile, parseObject } from '../../vaultFile'

const DISCORD_API = 'https://discord.com/api/v10'

// GUILDS (1<<0): enough to learn guild names and receive component interactions.
const INTENTS = 1 << 0

// Hub link (offline|connecting|live|error) -> the Ticket row's 3-state link.
const tkLink = (l: BotLink): TkBot['link'] => (l === 'error' ? 'offline' : l)

// Permission bits (decimal strings for channel overwrites).
const VIEW = 1n << 10n
const SEND = 1n << 11n
const HISTORY = 1n << 16n
const USER_ALLOW = (VIEW | SEND | HISTORY).toString() // 68608

// ----------------------------------------------------------------- disk shape
// Bot tokens live in the shared vault now (shared with the Bot Hub and the other
// bot scripts). `bots` may still appear in an older store.json: it is imported
// into the vault once, then dropped.
interface LegacyBot {
  id: string
  label: string
  botName: string | null
  botAvatar: string | null
  enc: string
}
interface Store {
  panels: TkPanel[]
  open: TkOpenTicket[]
  running: boolean
  /** The Bot Hub switches, one per bot. */
  botSwitches?: BotSwitches
  botsMigrated?: boolean
  bots?: LegacyBot[]
}
function emptyStore(): Store {
  return { panels: [], open: [], running: false, botsMigrated: true }
}

const encOk = (): boolean => {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}
const iconUrl = (guildId: string, icon: string | null): string | null =>
  icon ? `https://cdn.discordapp.com/icons/${guildId}/${icon}.png?size=32` : null

export function setupTickets(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'tickets')
  const storePath = join(dir, 'store.json')

  // Holds old bot tokens: never replaced when unreadable.
  const isList = (v: unknown): boolean => v === undefined || Array.isArray(v)
  const disk = documentFile<Store>(storePath, {
    name: 'tickets',
    parse: (text) => parseObject(text, (o) => isList(o.panels) && isList(o.open) && isList(o.bots)),
    empty: emptyStore
  })
  const load = (): Store => ({ ...emptyStore(), ...disk.load() })
  let store = load()

  const persist = (quiet?: boolean): void => {
    disk.save(store, quiet)
  }

  // One-time import of any bot stored by the old Ticket module into the shared
  // vault, keeping the SAME id so existing panels keep pointing at it.
  // What did not reach the vault stays here and is retried at the next launch. The
  // old list itself is the marker: old stores had no `botsMigrated` flag.
  if (Array.isArray(store.bots)) {
    const left = importLegacyBots(store.bots)
    if (left.length) store.bots = left
    else delete store.bots
    store.botsMigrated = !left.length
    persist(true) // automatic: the user changed nothing
  }

  let logs: TkLog[] = []
  // botId → live link + detail, fed by the shared gateway hub's handlers.
  const linkState = new Map<string, { link: TkBot['link']; detail: string | null }>()
  const botGuilds = new Map<string, BotGuildInfo[]>()
  const botSelfId = new Map<string, string>()
  // botId currently acquired through the hub by this module.
  const connected = new Set<string>()

  // ----------------------------------------------------------------- state
  const publicBot = (b: { id: string; label: string; botName: string | null; botAvatar: string | null }): TkBot => {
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
  const state = (): TkState => ({
    encryptionOk: encOk(),
    bots: listBots().map(publicBot),
    panels: store.panels,
    open: store.open,
    running: store.running,
    logs: logs.slice(-300)
  })
  const emit = (): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(TK.event, state())
    botRegistry.touch()
  }
  const flog = moduleLog('tickets')
  const log = (level: string, text: string, guild: string | null = null, guildId: string | null = null): void => {
    logs.push({ level, text, guild, at: Date.now() })
      notifyLog('tickets', level, text, guild, guildId ?? guild)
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

  // Interaction callbacks are authenticated by the interaction token, not the bot.
  const respond = async (i: BotInteraction, body: unknown): Promise<void> => {
    try {
      await fetch(`${DISCORD_API}/interactions/${i.id}/${i.token}/callback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      })
    } catch {
      /* best-effort ack */
    }
  }

  const botTokenOf = (botId: string): string | null => revealBot(botId)

  const openButton = (panel: TkPanel): unknown => ({
    type: 1,
    components: [{ type: 2, style: 1, label: panel.buttonLabel || TK_DEFAULTS.buttonLabel, custom_id: `ticket_open:${panel.id}` }]
  })
  const closeButton = (): unknown => ({
    type: 1,
    components: [{ type: 2, style: 4, label: '🔒 Fermer le ticket', custom_id: 'ticket_close' }]
  })

  // --------------------------------------------------------------- interactions
  const opening = new Set<string>()
  const onOpen = async (i: BotInteraction, panelId: string): Promise<void> => {
    const panel = store.panels.find((p) => p.id === panelId)
    if (!panel || !panel.enabled) {
      await respond(i, { type: 4, data: { content: 'Ce panneau est désactivé.', flags: 64 } })
      return
    }
    const token = botTokenOf(panel.botId)
    if (!token || !i.guildId) {
      await respond(i, { type: 4, data: { content: 'Erreur interne.', flags: 64 } })
      return
    }
    // one open ticket per user per panel
    const already = store.open.find((o) => o.panelId === panel.id && o.userId === i.userId)
    if (already) {
      await respond(i, {
        type: 4,
        data: { content: `Tu as déjà un ticket ouvert : <#${already.channelId}>`, flags: 64 }
      })
      return
    }
    // the channel creation is awaited: block a second click in the meantime
    const key = `${panel.id} ${i.userId}`
    if (opening.has(key)) {
      await respond(i, { type: 4, data: { content: 'Ticket en cours de création…', flags: 64 } })
      return
    }
    opening.add(key)
    const selfId = botSelfId.get(panel.botId)
    const overwrites: Record<string, unknown>[] = [
      { id: i.guildId, type: 0, deny: VIEW.toString() },
      { id: i.userId, type: 1, allow: USER_ALLOW }
    ]
    if (selfId) overwrites.push({ id: selfId, type: 1, allow: USER_ALLOW })
    if (panel.supportRoleId) overwrites.push({ id: panel.supportRoleId, type: 0, allow: USER_ALLOW })

    try {
      const safeName = i.username.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) || 'membre'
      const cr = await discord(token, `/guilds/${i.guildId}/channels`, {
        method: 'POST',
        body: {
          name: `ticket-${safeName}`,
          type: 0,
          parent_id: panel.categoryId || undefined,
          permission_overwrites: overwrites
        }
      })
      if (!cr.ok) {
        panel.lastError = `HTTP ${cr.status}`
        persist()
        log('warn', `création du salon → HTTP ${cr.status}`, panel.guildName, panel.guildId)
        await respond(i, {
          type: 4,
          data: { content: "Impossible de créer le ticket (permissions du bot ?).", flags: 64 }
        })
        return
      }
      const chan = (await cr.json()) as { id: string }
      store.open.push({
        channelId: chan.id,
        panelId: panel.id,
        guildId: i.guildId,
        userId: i.userId,
        username: i.username,
        openedAt: Date.now()
      })
      panel.openedCount += 1
      panel.lastOpenedName = i.username
      panel.lastError = null
      persist()
      // ephemeral confirmation to the clicker
      await respond(i, {
        type: 4,
        data: { content: `Ton ticket est ouvert : <#${chan.id}>`, flags: 64 }
      })
      // first message inside the ticket, with a close button
      await discord(token, `/channels/${chan.id}/messages`, {
        method: 'POST',
        body: {
          content: renderTicket(panel.ticketMessage || TK_DEFAULTS.ticketMessage, {
            user: i.username,
            mention: `<@${i.userId}>`
          }),
          allowed_mentions: { users: [i.userId] },
          components: [closeButton()]
        }
      })
      log('ok', `ticket ouvert par ${i.username}`, panel.guildName, panel.guildId)
      emit()
    } catch (e) {
      log('error', `ouverture : ${(e as Error).message}`, panel.guildName, panel.guildId)
      await respond(i, { type: 4, data: { content: 'Erreur lors de la création.', flags: 64 } })
    } finally {
      opening.delete(key)
    }
  }

  const onClose = async (i: BotInteraction): Promise<void> => {
    const ticket = store.open.find((o) => o.channelId === i.channelId)
    // ack the button so Discord does not show "interaction failed"
    await respond(i, { type: 6 })
    if (!ticket) return
    const panel = store.panels.find((p) => p.id === ticket.panelId)
    const token = panel ? botTokenOf(panel.botId) : null
    if (token && i.channelId) {
      try {
        await discord(token, `/channels/${i.channelId}`, { method: 'DELETE' })
      } catch {
        /* channel may already be gone */
      }
    }
    store.open = store.open.filter((o) => o.channelId !== i.channelId)
    persist()
    log('info', `ticket fermé (${ticket.username})`, panel?.guildName ?? null)
    emit()
  }

  const onInteraction = (i: BotInteraction): void => {
    if (i.customId.startsWith('ticket_open:')) {
      void onOpen(i, i.customId.slice('ticket_open:'.length))
    } else if (i.customId === 'ticket_close') {
      void onClose(i)
    }
  }

  // --------------------------------------------------------------- gateways (hub)
  const stopGateways = (): void => {
    for (const botId of connected) botHub.release(botId, 'tickets')
    connected.clear()
    linkState.clear()
  }

  const startGateways = (): void => {
    // Release bots no longer needed, then connect every bot with an enabled panel.
    const needed = new Set(
      store.panels.filter((x) => x.enabled && botRuns(store.botSwitches, x.botId)).map((x) => x.botId)
    )
    for (const botId of Array.from(connected)) {
      if (!needed.has(botId)) {
        botHub.release(botId, 'tickets')
        connected.delete(botId)
        linkState.delete(botId)
      }
    }
    for (const botId of needed) {
      const token = botTokenOf(botId)
      if (!token) continue
      if (!linkState.has(botId)) linkState.set(botId, { link: 'connecting', detail: null })
      connected.add(botId)
      botHub.acquire(botId, 'tickets', token, INTENTS, {
        onReady: (self) => {
          botSelfId.set(botId, self.id)
          log('ok', `bot connecté : ${self.username}`)
        },
        onGuilds: (guilds) => botGuilds.set(botId, guilds),
        onInteraction,
        onStatus: (link, detail) => {
          linkState.set(botId, { link: tkLink(link), detail: detail ?? null })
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
    log('info', 'système de tickets démarré')
    emit()
  }
  const stopRunning = (): void => {
    store.running = false
    persist()
    stopGateways()
    log('info', 'système de tickets arrêté')
    emit()
  }

  const hasSettings = (botId: string): boolean => store.panels.some((x) => x.botId === botId)

  botRegistry.register({
    id: 'tickets',
    get: () => {
      const links = Array.from(linkState.values(), (v) => v.link)
      const link = !store.running ? 'offline' : links.includes('live') || !links.includes('connecting') ? 'live' : 'connecting'
      return { enabled: store.running, link }
    },
    setEnabled: (on) => (on ? startRunning() : stopRunning()),
    of: (botId) => {
      const mine = store.panels.filter((x) => x.botId === botId)
      const active = mine.filter((x) => x.enabled)
      const link = connected.has(botId) ? botHub.statusOf(botId) : null
      return botModule('tickets', {
        running: store.running,
        switches: store.botSwitches,
        botId,
        configured: mine.length > 0,
        missing: !mine.length ? 'bh.need.tickets' : !active.length ? 'bh.need.paused' : null,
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
    if (connected.delete(botId)) botHub.release(botId, 'tickets')
    linkState.delete(botId)
  })

  // --------------------------------------------------------------- handlers
  ipcMain.handle(TK.getState, () => state())

  ipcMain.handle(TK.addBot, async (_e, label: string, token: string) => {
    const r = await addBotValidated(String(label ?? ''), String(token ?? ''))
    if (r.ok && r.bot) {
      log('ok', `bot ajouté : ${r.bot.botName ?? r.bot.label}`)
      emit()
      return { ok: true, bot: publicBot(r.bot) }
    }
    return { ok: false, error: r.error }
  })

  ipcMain.handle(TK.removeBot, (_e, id: string) => {
    const botId = String(id)
    vaultRemoveBot(botId) // first: if the vault refuses, nothing else changes
    store.panels = store.panels.filter((p) => p.botId !== botId)
    if (connected.has(botId)) {
      botHub.release(botId, 'tickets')
      connected.delete(botId)
    }
    linkState.delete(botId)
    botGuilds.delete(botId)
    botSelfId.delete(botId)
    persist()
    if (store.running) startGateways()
    emit()
    return state()
  })

  ipcMain.handle(TK.listGuilds, async (_e, botId: string): Promise<TkGuildChannels[]> => {
    const token = botTokenOf(botId)
    if (!token) return []
    try {
      const gr = await discord(token, '/users/@me/guilds')
      if (!gr.ok) return []
      const guilds = (await gr.json()) as { id: string; name: string; icon: string | null }[]
      const out: TkGuildChannels[] = []
      for (const g of guilds) {
        try {
          const [cr, rr] = await Promise.all([
            discord(token, `/guilds/${g.id}/channels`),
            discord(token, `/guilds/${g.id}/roles`)
          ])
          if (!cr.ok) continue
          const chans = (await cr.json()) as { id: string; name: string; type: number }[]
          const roles = rr.ok ? ((await rr.json()) as { id: string; name: string }[]) : []
          out.push({
            guildId: g.id,
            guildName: g.name,
            guildIcon: iconUrl(g.id, g.icon),
            channels: chans
              .filter((c) => c.type === 0 || c.type === 4 || c.type === 5)
              .map((c) => ({ id: c.id, name: c.name, type: c.type })),
            roles: roles.filter((r) => r.name !== '@everyone').map((r) => ({ id: r.id, name: r.name }))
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

  ipcMain.handle(TK.savePanel, (_e, data: Partial<TkPanel>): TkPanel => {
    const existing = data.id ? store.panels.find((p) => p.id === data.id) : null
    if (existing) {
      Object.assign(existing, {
        botId: data.botId ?? existing.botId,
        guildId: data.guildId ?? existing.guildId,
        guildName: data.guildName ?? existing.guildName,
        panelChannelId: data.panelChannelId ?? existing.panelChannelId,
        categoryId: data.categoryId !== undefined ? data.categoryId : existing.categoryId,
        supportRoleId: data.supportRoleId !== undefined ? data.supportRoleId : existing.supportRoleId,
        buttonLabel: data.buttonLabel ?? existing.buttonLabel,
        panelTitle: data.panelTitle ?? existing.panelTitle,
        panelMessage: data.panelMessage ?? existing.panelMessage,
        ticketMessage: data.ticketMessage ?? existing.ticketMessage,
        enabled: data.enabled ?? existing.enabled
      })
      persist()
      if (store.running) startGateways()
      emit()
      return existing
    }
    const p: TkPanel = {
      id: randomUUID(),
      botId: data.botId ?? '',
      guildId: data.guildId ?? '',
      guildName: data.guildName ?? '',
      panelChannelId: data.panelChannelId ?? '',
      categoryId: data.categoryId ?? null,
      supportRoleId: data.supportRoleId ?? null,
      buttonLabel: data.buttonLabel ?? TK_DEFAULTS.buttonLabel,
      panelTitle: data.panelTitle ?? TK_DEFAULTS.panelTitle,
      panelMessage: data.panelMessage ?? TK_DEFAULTS.panelMessage,
      ticketMessage: data.ticketMessage ?? TK_DEFAULTS.ticketMessage,
      enabled: data.enabled ?? true,
      openedCount: 0,
      lastOpenedName: null,
      lastError: null
    }
    store.panels.push(p)
    persist()
    if (store.running) startGateways()
    emit()
    return p
  })

  ipcMain.handle(TK.removePanel, (_e, id: string) => {
    store.panels = store.panels.filter((p) => p.id !== id)
    persist()
    if (store.running) startGateways()
    emit()
    return state()
  })

  ipcMain.handle(TK.togglePanel, (_e, id: string, enabled: boolean) => {
    const p = store.panels.find((x) => x.id === id)
    if (p) {
      p.enabled = enabled
      persist()
      if (store.running) startGateways()
      emit()
    }
    return state()
  })

  ipcMain.handle(TK.postPanel, async (_e, id: string) => {
    const panel = store.panels.find((p) => p.id === id)
    if (!panel) return { ok: false, error: 'not-found' }
    const token = botTokenOf(panel.botId)
    if (!token) return { ok: false, error: 'bot-missing' }
    try {
      const r = await discord(token, `/channels/${panel.panelChannelId}/messages`, {
        method: 'POST',
        body: {
          embeds: [{ title: panel.panelTitle || TK_DEFAULTS.panelTitle, description: panel.panelMessage }],
          components: [openButton(panel)]
        }
      })
      if (!r.ok) {
        panel.lastError = `HTTP ${r.status}`
        persist()
        emit()
        return { ok: false, error: `HTTP ${r.status}` }
      }
      log('ok', 'panneau de tickets publié', panel.guildName, panel.guildId)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle(TK.closeTicket, async (_e, channelId: string) => {
    const ticket = store.open.find((o) => o.channelId === channelId)
    if (!ticket) return { ok: false, error: 'not-found' }
    const panel = store.panels.find((p) => p.id === ticket.panelId)
    const token = panel ? botTokenOf(panel.botId) : null
    if (token) {
      try {
        await discord(token, `/channels/${channelId}`, { method: 'DELETE' })
      } catch {
        /* already gone */
      }
    }
    store.open = store.open.filter((o) => o.channelId !== channelId)
    persist()
    log('info', `ticket fermé manuellement (${ticket.username})`, panel?.guildName ?? null)
    emit()
    return { ok: true }
  })

  ipcMain.handle(TK.start, () => {
    startRunning()
    return state()
  })

  ipcMain.handle(TK.stop, () => {
    stopRunning()
    return state()
  })

  ipcMain.handle(TK.clearLogs, () => {
    logs = []
    emit()
    return state()
  })

  // Resume the ticket system if it was running in a previous session.
  if (store.running) startGateways()

  return () => {
    stopGateways()
    botRegistry.unregister('tickets')
    offRemoved()
    for (const ch of Object.values(TK)) {
      if (ch !== TK.event) ipcMain.removeHandler(ch)
    }
  }
}
