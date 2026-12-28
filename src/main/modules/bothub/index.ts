import { BrowserWindow, ipcMain } from 'electron'
import {
  BH,
  type BhBotLive,
  type BhCatalogItem,
  type BhFeature,
  type BhState
} from '@shared/bots'
import { MODULE_BY_ID, type ModuleId } from '@shared/modules'
import { moduleLog } from '../../logging'
import { botHub } from '../../bots/hub'
import { botRegistry } from '../../bots/registry'
import {
  addBotValidated,
  encryptionAvailable,
  listBots,
  removeBot as vaultRemoveBot,
  revealBot
} from '../../bots/vault'

const flog = moduleLog('bothub')
const PREVIEW = 'panel:preview'
// GUILDS intent: enough to learn the bot's servers for the profile card.
const PREVIEW_INTENTS = 1 << 0

// Bot scripts that are not yet wired into the hub as toggles. Listed in the
// catalog with a shortcut to their own page, so every bot script is reachable
// from here even before it is migrated.
const BOT_SCRIPTS: ModuleId[] = ['greeter', 'tickets', 'twitch', 'servermod', 'ttsbot']

/**
 * Backend for the Bot Hub panel: the shared bot vault + each bot's live gateway
 * connection + the switchable bot scripts. Mirrors the Selfbot Hub, but for real
 * bot tokens (no ToS risk) sharing one gateway per bot through botHub.
 */
export function setupBotHub(getWindow: () => BrowserWindow | null): () => void {
  // botId -> true while the panel holds a preview connection open.
  const previews = new Set<string>()

  const live = (): Record<string, BhBotLive> => {
    const out: Record<string, BhBotLive> = {}
    for (const b of listBots()) {
      const users = botHub.consumersOf(b.id)
      if (users.length === 0) continue
      const s = botHub.statusOf(b.id)
      out[b.id] = {
        id: b.id,
        link: s.link,
        detail: s.detail,
        guilds: botHub.guildCount(b.id),
        users,
        previewing: previews.has(b.id)
      }
    }
    return out
  }

  const features = (): BhFeature[] =>
    botRegistry.list().map((f) => ({
      id: f.id,
      nameKey: f.nameKey,
      enabled: f.enabled,
      link: f.link,
      detail: f.detail
    }))

  const catalog = (): BhCatalogItem[] => {
    const wired = new Set(botRegistry.list().map((f) => f.id))
    return BOT_SCRIPTS.filter((id) => !wired.has(id))
      .map((id) => MODULE_BY_ID[id])
      .filter(Boolean)
      .map((m) => ({ id: m.id, nameKey: m.nameKey, descKey: m.descKey, icon: m.icon }))
  }

  const state = (): BhState => ({
    encryptionOk: encryptionAvailable(),
    bots: listBots(),
    live: live(),
    features: features(),
    catalog: catalog()
  })

  const push = (): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(BH.event, state())
  }

  const onHubChange = (): void => push()
  const onRegistryChange = (): void => push()
  botHub.on('change', onHubChange)
  botRegistry.on('change', onRegistryChange)

  ipcMain.handle(BH.getState, (): BhState => state())

  ipcMain.handle(BH.addBot, async (_e, label: string, token: string) => {
    const r = await addBotValidated(String(label ?? ''), String(token ?? ''))
    if (r.ok) flog.info(`bot ajouté : ${r.bot?.botName ?? r.bot?.label}`)
    push()
    return r
  })

  ipcMain.handle(BH.removeBot, (_e, id: string): BhState => {
    const botId = String(id)
    if (previews.has(botId)) {
      botHub.release(botId, PREVIEW)
      previews.delete(botId)
    }
    vaultRemoveBot(botId)
    push()
    return state()
  })

  ipcMain.handle(BH.setEnabled, async (_e, featureId: string, on: boolean): Promise<BhState> => {
    await botRegistry.setEnabled(String(featureId), !!on)
    return state()
  })

  ipcMain.handle(BH.preview, (_e, id: string): BhState => {
    const botId = String(id)
    const token = revealBot(botId)
    if (token) {
      botHub.acquire(botId, PREVIEW, token, PREVIEW_INTENTS, {})
      previews.add(botId)
    }
    push()
    return state()
  })

  ipcMain.handle(BH.unpreview, (_e, id: string): BhState => {
    const botId = String(id)
    botHub.release(botId, PREVIEW)
    previews.delete(botId)
    push()
    return state()
  })

  flog.info('panel Bot Hub prêt')

  return () => {
    botHub.off('change', onHubChange)
    botRegistry.off('change', onRegistryChange)
    for (const botId of previews) botHub.release(botId, PREVIEW)
    previews.clear()
    ipcMain.removeHandler(BH.getState)
    ipcMain.removeHandler(BH.addBot)
    ipcMain.removeHandler(BH.removeBot)
    ipcMain.removeHandler(BH.setEnabled)
    ipcMain.removeHandler(BH.preview)
    ipcMain.removeHandler(BH.unpreview)
  }
}
