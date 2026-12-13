import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import {
  SB,
  type SbAccountRef,
  type SbActive,
  type SbCatalogItem,
  type SbFeature,
  type SbState
} from '@shared/selfbot'
import { MODULES } from '@shared/modules'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'
import { hub } from '../../selfbot/hub'
import { registry } from '../../selfbot/registry'

const flog = moduleLog('selfbot')
const PREVIEW = 'panel:preview'

/**
 * Backend for the Selfbot panel. The hub is pointed at ONE active account at a
 * time (login / switch / add), and every script runs on that account. Switching
 * the active account moves the running scripts onto it. The panel can also hold
 * the account connected on its own (login) just to show the profile card.
 */
export function setupSelfbot(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'selfbot')
  const file = join(dir, 'config.json')

  let activeAccountId: string | null = null
  let previewHeld = false
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.activeAccountId === 'string') activeAccountId = raw.activeAccountId
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }

  // Default the active account to the first vault entry if none chosen yet.
  const accountsList = (): SbAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))
  if (!activeAccountId) {
    const first = listEntries()[0]
    if (first) activeAccountId = first.id
  }

  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ activeAccountId }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const active = (): SbActive | null => {
    if (!activeAccountId) return null
    const label = listEntries().find((e) => e.id === activeAccountId)?.label ?? activeAccountId
    const snap = hub.snapshot().find((s) => s.accountId === activeAccountId)
    if (!snap) {
      return { accountId: activeAccountId, label, tag: null, link: 'offline', error: null, users: [], profile: null }
    }
    return {
      accountId: activeAccountId,
      label,
      tag: snap.tag,
      link: snap.link,
      error: snap.error,
      users: snap.users,
      profile: hub.profile(activeAccountId)
    }
  }

  const features = (): SbFeature[] =>
    registry.list().map((f) => ({
      id: f.id,
      nameKey: f.nameKey,
      accountId: f.accountId,
      enabled: f.enabled,
      link: f.link,
      tag: f.tag,
      error: f.error,
      activity: f.activity ?? null
    }))

  // Every token script not wired into the hub yet, listed with a link to its page.
  const catalog = (): SbCatalogItem[] => {
    const wired = new Set(registry.list().map((f) => f.id))
    return MODULES.filter((m) => m.needsToken && m.id !== 'selfbot' && !wired.has(m.id)).map((m) => ({
      id: m.id,
      nameKey: m.nameKey,
      descKey: m.descKey,
      icon: m.icon
    }))
  }

  const state = (): SbState => ({
    accounts: accountsList(),
    activeAccountId,
    active: active(),
    loggedIn: previewHeld,
    features: features(),
    catalog: catalog()
  })

  const push = (): void => {
    getWindow()?.webContents.send(SB.event, state())
  }

  const onHubChange = (): void => push()
  const onRegistryChange = (): void => push()
  hub.on('change', onHubChange)
  registry.on('change', onRegistryChange)

  const loginActive = async (): Promise<void> => {
    if (!activeAccountId) return
    const token = revealEntry(activeAccountId)
    if (!token) return
    previewHeld = true
    await hub.acquire(activeAccountId, PREVIEW, token)
    push()
  }

  const logoutActive = (): void => {
    if (activeAccountId) hub.release(activeAccountId, PREVIEW)
    previewHeld = false
    push()
  }

  ipcMain.handle(SB.getState, (): SbState => state())

  ipcMain.handle(SB.setEnabled, async (_e, id: string, on: boolean): Promise<SbState> => {
    // Enabling binds the script to the active account first.
    if (on) registry.setAccount(String(id), activeAccountId)
    await registry.setEnabled(String(id), !!on)
    return state()
  })

  ipcMain.handle(SB.setActive, async (_e, accountId: string | null): Promise<SbState> => {
    const next = accountId || null
    if (next === activeAccountId) return state()
    // Release the old preview hold; move every script onto the new account.
    if (previewHeld && activeAccountId) hub.release(activeAccountId, PREVIEW)
    activeAccountId = next
    save()
    for (const f of registry.list()) registry.setAccount(f.id, activeAccountId)
    if (previewHeld) await loginActive()
    push()
    return state()
  })

  ipcMain.handle(SB.login, async (): Promise<SbState> => {
    await loginActive()
    return state()
  })

  ipcMain.handle(SB.logout, (): SbState => {
    logoutActive()
    return state()
  })

  flog.info('panel Selfbot prêt')

  return () => {
    hub.off('change', onHubChange)
    registry.off('change', onRegistryChange)
    if (previewHeld && activeAccountId) hub.release(activeAccountId, PREVIEW)
    ipcMain.removeHandler(SB.getState)
    ipcMain.removeHandler(SB.setEnabled)
    ipcMain.removeHandler(SB.setActive)
    ipcMain.removeHandler(SB.login)
    ipcMain.removeHandler(SB.logout)
  }
}
