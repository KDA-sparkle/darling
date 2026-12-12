import { BrowserWindow, ipcMain } from 'electron'
import {
  SB,
  type SbAccountRef,
  type SbCatalogItem,
  type SbConnection,
  type SbFeature,
  type SbState
} from '@shared/selfbot'
import { MODULES } from '@shared/modules'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { hub } from '../../selfbot/hub'
import { registry } from '../../selfbot/registry'

const flog = moduleLog('selfbot')

/**
 * Backend for the Selfbot panel. It owns no connection of its own: it reads the
 * shared hub (live logins) and the feature registry (switchable scripts), and
 * relays on/off and account changes. One place to see every active login and
 * decide which scripts run on it.
 */
export function setupSelfbot(getWindow: () => BrowserWindow | null): () => void {
  const accounts = (): SbAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const connections = (): SbConnection[] => {
    const byId = new Map(listEntries().map((e) => [e.id, e.label]))
    return hub.snapshot().map((c) => ({
      accountId: c.accountId,
      label: byId.get(c.accountId) ?? c.accountId,
      tag: c.tag,
      link: c.link,
      error: c.error,
      users: c.users,
      profile: hub.profile(c.accountId)
    }))
  }

  const features = (): SbFeature[] =>
    registry.list().map((f) => ({
      id: f.id,
      nameKey: f.nameKey,
      accountId: f.accountId,
      enabled: f.enabled,
      link: f.link,
      tag: f.tag,
      error: f.error
    }))

  // Every token script that isn't wired into the hub yet, so the panel can list
  // them all with a link to their own page (migration is progressive).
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
    accounts: accounts(),
    connections: connections(),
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

  ipcMain.handle(SB.getState, (): SbState => state())
  ipcMain.handle(SB.setEnabled, async (_e, id: string, on: boolean): Promise<SbState> => {
    await registry.setEnabled(String(id), !!on)
    return state()
  })
  ipcMain.handle(SB.setAccount, (_e, id: string, accountId: string | null): SbState => {
    registry.setAccount(String(id), accountId || null)
    return state()
  })

  flog.info('panel Selfbot prêt')

  return () => {
    hub.off('change', onHubChange)
    registry.off('change', onRegistryChange)
    ipcMain.removeHandler(SB.getState)
    ipcMain.removeHandler(SB.setEnabled)
    ipcMain.removeHandler(SB.setAccount)
  }
}
