// Electron side of the TTS Bot module: settings file, IPC and the Bot Hub switch.
import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import {
  TTS,
  TTS_MAX_CHARS,
  cleanProfile,
  cleanWords,
  type TtsControl,
  type TtsGuild,
  type TtsMember,
  type TtsProblemCode,
  type TtsProfile,
  type TtsState,
  type TtsVoice
} from '../../../shared/ttsbot'
import { isLockedVoice } from '../../../shared/ttsCatalogue'
import { botHub } from '../../bots/hub'
import { botRegistry } from '../../bots/registry'
import { botModule, botRuns, botSwitchOn, turnBot } from '../../../shared/botmodules'
import { addBotValidated, listBots, onBotRemoved, revealBot } from '../../bots/vault'
import { moduleLog } from '../../logging'
import { documentFile, parseObject } from '../../vaultFile'
import { encodeWav, shape } from './audio'
import { createTtsCore, emptyTtsStore, type TtsStore } from './core'
import { createEngines, runProcess } from './engines'
import { setupLocalVoice } from './localVoice'

const API = 'https://discord.com/api/v10'
/** Problems that keep the bot from doing its job, shown on its Bot Hub card. */
const TTS_BLOCKING = new Set<TtsProblemCode>([
  'intents',
  'command-denied',
  'command-conflict',
  'no-view',
  'no-connect',
  'no-speak',
  'join-failed',
  'synth-failed',
  'gateway-lost',
  'too-many-connections',
  'not-secure'
])

export function setupTtsBot(getWindow: () => BrowserWindow | null): () => void {
  const flog = moduleLog('ttsbot')
  const isRecord = (v: unknown): boolean => v === undefined || (!!v && typeof v === 'object' && !Array.isArray(v))
  const disk = documentFile<TtsStore>(join(app.getPath('userData'), 'ttsbot', 'store.json'), {
    name: 'ttsbot',
    parse: (text) =>
      parseObject(text, (o) => (o.profiles === undefined || Array.isArray(o.profiles)) && isRecord(o.memberVoices) && isRecord(o.commands) && isRecord(o.words) && isRecord(o.prints) && isRecord(o.licences)),
    empty: emptyTtsStore
  })
  const loaded: TtsStore = { ...emptyTtsStore(), ...disk.load() }
  // Ids are not said: only that a file asked for a voice that cannot be used.
  const lockedFound = (): void => flog.write('warn', 'voix verrouillée dans les réglages : une voix gratuite est utilisée à sa place')
  if ([...loaded.profiles, ...Object.values(loaded.memberVoices ?? {})].some((x) => isLockedVoice(x?.voice))) lockedFound()
  const loadedAt = Date.now()
  const store: TtsStore = {
    ...loaded,
    profiles: loaded.profiles.map((p) => cleanProfile(p)),
    words: Object.fromEntries(Object.entries(loaded.words ?? {}).map(([id, list]) => [id, cleanWords(list)]))
  }
  const save = (): void => {
    disk.save(store)
  }

  const local = setupLocalVoice(getWindow, (level, text) => flog.write(level, text), {
    accepted: (engine) => typeof store.licences?.[engine] === 'string',
    accept: (engine) => {
      store.licences = { ...store.licences, [engine]: new Date().toISOString() }
      save()
    }
  })
  const engines = createEngines({ fetch, run: runProcess, platform: process.platform, local: local.engines })
  let changedTimer: ReturnType<typeof setTimeout> | null = null

  const core = createTtsCore({
    hub: botHub,
    token: revealBot,
    fetch,
    engines,
    store: () => store,
    save,
    changed: () => changed(),
    log: (level, text) => flog.write(level, text)
  })

  const state = (): TtsState => ({
    running: store.running,
    bots: listBots().map((b) => {
      const link = botHub.statusOf(b.id)
      const used =
          store.running && botRuns(store.botSwitches, b.id) && store.profiles.some((p) => p.enabled && p.botId === b.id)
      return {
        id: b.id,
        label: b.label,
        botName: b.botName,
        botAvatar: b.botAvatar,
        link: !used || link.link === 'error' ? 'offline' : link.link,
        detail: link.detail
      }
    }),
    profiles: store.profiles,
    words: store.words,
    sessions: core.sessions(),
    problems: [
      ...core.problems(),
      ...store.profiles.filter((p) => p.voiceLocked).map((p) => ({ botId: p.botId, guildId: p.guildId, code: 'voice-locked' as const, at: loadedAt }))
    ]
  })

  /** Several changes in a row reach the page as one. */
  const changed = (): void => {
    changedTimer ??= setTimeout(() => {
      changedTimer = null
      const win = getWindow()
      if (win && !win.isDestroyed()) win.webContents.send(TTS.event, state())
      botRegistry.touch()
    }, 50)
  }

  const setRunning = (on: boolean): void => {
    store.running = on
    save()
    core.apply(true)
  }

  botRegistry.register({
    id: 'ttsbot',
    get: () => {
      const links = store.profiles.filter((p) => p.enabled && botRuns(store.botSwitches, p.botId)).map((p) => botHub.statusOf(p.botId).link)
      return { enabled: store.running, link: !store.running ? 'offline' : links.includes('live') || !links.length ? 'live' : 'connecting' }
    },
    setEnabled: setRunning,
    of: (botId) => {
      const mine = store.profiles.filter((p) => p.botId === botId)
      const active = mine.filter((p) => p.enabled)
      const link = active.length && store.running ? botHub.statusOf(botId) : null
      const problem = core
        .problems()
        .filter((x) => x.botId === botId && TTS_BLOCKING.has(x.code))
        .sort((a, b) => b.at - a.at)[0]
      const noChannel = (p: TtsProfile): boolean => p.sources.channel && !p.textChannelId && !p.sources.voiceChat && !p.sources.command
      return botModule('ttsbot', {
        running: store.running,
        switches: store.botSwitches,
        botId,
        configured: mine.length > 0,
        missing: !mine.length
          ? 'bh.need.tts'
          : !active.length
            ? 'bh.need.paused'
            : active.every((p) => !p.sources.channel && !p.sources.voiceChat && !p.sources.command)
              ? 'bh.need.ttsSource'
              : active.every(noChannel)
                ? 'bh.need.ttsChannel'
                : null,
        error: active.length && !revealBot(botId) ? 'bh.err.token' : problem ? `tts.problem.${problem.code}` : null,
        link: link?.link ?? 'live',
        detail: link?.detail
      })
    },
    setBot: (botId, on) => {
      const wakes = listBots()
        .map((b) => b.id)
        .filter((id) => botSwitchOn(true, store.botSwitches, id, store.profiles.some((p) => p.botId === id)))
      const next = turnBot(store.running, store.botSwitches, botId, on, wakes)
      store.botSwitches = next.switches
      store.running = next.running
      save()
      core.apply(true)
      changed()
    }
  })

  const get = async <T>(botId: string, path: string): Promise<T | null> => {
    const token = revealBot(botId)
    if (!token) return null
    try {
      const r = await fetch(`${API}${path}`, { headers: { Authorization: `Bot ${token}` }, signal: AbortSignal.timeout(10_000) })
      return r.ok ? ((await r.json()) as T) : null
    } catch {
      return null
    }
  }

  const snowflake = (v: unknown): string => (/^\d{1,25}$/.test(String(v)) ? String(v) : '0')

  ipcMain.handle(TTS.getState, () => state())

  ipcMain.handle(TTS.addBot, async (_e, label: string, token: string) => {
    const r = await addBotValidated(String(label ?? ''), String(token ?? ''))
    changed()
    return r.ok && r.bot ? { ok: true, botId: r.bot.id } : { ok: false, error: r.error }
  })

  ipcMain.handle(TTS.listGuilds, async (_e, botId: string): Promise<TtsGuild[]> => {
    const guilds = await get<{ id: string; name: string }[]>(String(botId), '/users/@me/guilds')
    const out: TtsGuild[] = []
    for (const g of guilds ?? []) {
      const channels = await get<{ id: string; name: string; type: number }[]>(String(botId), `/guilds/${g.id}/channels`)
      out.push({
        guildId: g.id,
        guildName: g.name,
        channels: (channels ?? []).filter((c) => c.type === 0 || c.type === 5).map((c) => ({ id: c.id, name: c.name }))
      })
    }
    return out
  })

  ipcMain.handle(TTS.searchMembers, async (_e, botId: string, guildId: string, query: string): Promise<TtsMember[]> => {
    interface Raw {
      nick?: string | null
      user: { id: string; username: string; global_name?: string | null; avatar?: string | null; bot?: boolean }
    }
    const q = String(query ?? '').trim().slice(0, 100)
    if (!q) return []
    const base = `/guilds/${snowflake(guildId)}/members`
    const found = /^\d{15,25}$/.test(q)
      ? [await get<Raw>(String(botId), `${base}/${q}`)]
      : ((await get<Raw[]>(String(botId), `${base}/search?limit=10&query=${encodeURIComponent(q)}`)) ?? [])
    return found.flatMap((m) =>
      m?.user && !m.user.bot
        ? [{
            id: m.user.id,
            name: m.nick || m.user.global_name || m.user.username,
            avatar: m.user.avatar ? `https://cdn.discordapp.com/avatars/${m.user.id}/${m.user.avatar}.png?size=64` : null
          }]
        : []
    )
  })

  ipcMain.handle(TTS.listVoices, (): Promise<TtsVoice[]> => core.voices())

  ipcMain.handle(TTS.saveProfile, (_e, raw: TtsProfile) => {
    const p = cleanProfile(raw ?? {})
    if (!p.botId || !p.guildId) return state()
    const at = store.profiles.findIndex((x) => x.botId === p.botId && x.guildId === p.guildId)
    const old = store.profiles[at]
    if (old) {
      // A locked voice cannot be chosen: the one of the server stays.
      if (isLockedVoice(raw.voice)) p.voice = old.voice
      // The warning stays until another voice is chosen.
      if (old.voiceLocked && p.voice === old.voice) p.voiceLocked = true
      else delete p.voiceLocked
    } else if (isLockedVoice(raw.voice)) lockedFound()
    if (at < 0) store.profiles.push(p)
    else store.profiles[at] = p
    save()
    core.apply(true)
    return state()
  })

  ipcMain.handle(TTS.removeProfile, (_e, botId: string, guildId: string) => {
    store.profiles = store.profiles.filter((p) => !(p.botId === botId && p.guildId === guildId))
    save()
    core.apply(true)
    return state()
  })

  ipcMain.handle(TTS.saveWords, (_e, botId: string, words: unknown) => {
    // Only for a bot that exists: nothing else can grow the file.
    if (listBots().some((b) => b.id === botId)) {
      store.words[botId] = cleanWords(words)
      save()
    }
    return state()
  })

  ipcMain.handle(TTS.setRunning, (_e, on: boolean) => {
    setRunning(on === true)
    return state()
  })

  ipcMain.handle(TTS.preview, async (_e, p: { voice: string; speed: number; volume: number; text: string; online: boolean }) => {
    if (isLockedVoice(p?.voice)) return { ok: false, reason: 'voice-locked' }
    try {
      const q = cleanProfile({ voice: p?.voice, speed: p?.speed, volume: p?.volume })
      const pcm = await engines.synthesize(String(p?.text ?? '').slice(0, TTS_MAX_CHARS), q.voice, p?.online === true)
      return { ok: true, wav: new Uint8Array(encodeWav(await shape(pcm, q.speed, q.volume))), fallback: pcm.fallback, reason: pcm.reason }
    } catch {
      return { ok: false }
    }
  })

  ipcMain.handle(TTS.control, (_e, botId: string, guildId: string, action: TtsControl) => {
    if (['skip', 'clear', 'stop', 'leave'].includes(action)) core.control(String(botId), String(guildId), action)
    return state()
  })

  // A removed bot leaves voice at once, and its servers go with it.
  const offRemoved = onBotRemoved((botId) => {
    store.profiles = store.profiles.filter((p) => p.botId !== botId)
    delete store.words[botId]
    save()
    core.apply()
  })

  // Nothing connects unless the user switched the module on.
  if (store.running) core.apply()

  return () => {
    offRemoved()
    core.close()
    local.dispose()
    if (changedTimer) clearTimeout(changedTimer)
    botRegistry.unregister('ttsbot')
    for (const channel of Object.values(TTS)) if (channel !== TTS.event) ipcMain.removeHandler(channel)
  }
}
