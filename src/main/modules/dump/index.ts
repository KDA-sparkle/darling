import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync } from 'node:fs'
import { DU, DU_DEFAULT_CONFIG, DU_MAX_LIMIT, type DuAccountRef, type DuConfig, type DuLink, type DuLog, type DuProgress, type DuState } from '@shared/dump'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { sbSettings } from '../../selfbot/settings'
import DumpDriver, { recoverExports } from './dump.js'

const flog = moduleLog('dump')
const MAX_LOGS = 120

interface StatusEvent {
  link: DuLink
  tag: string | null
  error: string | null
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: DuConfig): void
  setOutDir(dir: string): void
  setEnabled(on: boolean): void
  disconnect(): void
  run(): Promise<void>
  stop(): void
  getLastFolder(): string | null
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: DuLog) => void): void
  on(event: 'progress', cb: (p: DuProgress) => void): void
  on(event: 'running', cb: (r: boolean) => void): void
}

function sanitizeConfig(c: DuConfig): DuConfig {
  return {
    ...c,
    channelId: String(c.channelId ?? '').replace(/\D/g, ''),
    limit: Math.max(0, Math.min(DU_MAX_LIMIT, Number(c.limit) || 0))
  }
}

export function setupDump(getWindow: () => BrowserWindow | null): () => void {
  const outDir = join(app.getPath('downloads'), 'Darling Dumps')
  try {
    for (const path of recoverExports(outDir) as string[]) flog.warn(`export interrompu récupéré : ${path}`)
  } catch (err) {
    flog.warn(`exports interrompus non repris : ${(err as Error).message}`)
  }
  // Per-account config (hub rework, Option B): each account keeps its own settings.
  const store = createPerAccountStore<DuConfig>({
    module: 'dump',
    defaults: { ...DU_DEFAULT_CONFIG },
    sanitize: sanitizeConfig
  })
  const currentId = (): string | null => store.getCurrentAccountId()

  // Progress and logs kept per account, so several accounts can dump at once
  // (hub rework, Phase 3).
  const progressByAcct = new Map<string, DuProgress>()
  const progressFor = (id: string | null): DuProgress => (id ? progressByAcct.get(id) ?? { running: false, fetched: 0, lastPath: null } : { running: false, fetched: 0, lastPath: null })
  const logsByAcct = new Map<string, DuLog[]>()
  const logsFor = (id: string | null): DuLog[] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): DuAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): DuState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as DuLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      config: store.getConfig(id),
      progress: progressFor(id),
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(DU.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (DumpDriver as unknown as { new (): DriverLike })()
    driver.setOutDir(outDir)
    driver.on('progress', (p) => {
      progressByAcct.set(id, p)
      sendIfSelected(id)
    })
    driver.on('running', (r) => {
      progressByAcct.set(id, { ...progressFor(id), running: r })
      sendIfSelected(id)
    })
    driver.on('log', (l) => {
      logsByAcct.set(id, [l, ...logsFor(id)].slice(0, MAX_LOGS))
      if (l.level === 'error') flog.error(l.text)
      else if (l.level === 'warn') flog.warn(l.text)
      else flog.info(l.text)
      sendIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<DuConfig>({
    id: 'dump',
    nameKey: 'mod.dump.name',
    store,
    createDriver,
    onAttach: (id, driver) => (driver as DriverLike).setConfig(store.getConfig(id)),
    onDispose: (id) => progressByAcct.delete(id),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(DU.getState, (): DuState => state())
  ipcMain.handle(DU.setAccount, (_e, id: string | null): DuState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(DU.connect, async (): Promise<DuState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(DU.disconnect, (): DuState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(DU.setConfig, (_e, patch: Partial<DuConfig>): DuState => {
    const id = currentId()
    store.patchConfig(id, patch || {})
    ;(multi.driverFor(id) as DriverLike | null)?.setConfig(store.getConfig(id))
    push()
    return state()
  })
  ipcMain.handle(DU.run, async (): Promise<DuState> => {
    void (multi.driverFor(currentId()) as DriverLike | null)?.run()
    return state()
  })
  ipcMain.handle(DU.stop, (): DuState => {
    ;(multi.driverFor(currentId()) as DriverLike | null)?.stop()
    return state()
  })
  ipcMain.handle(DU.openFolder, async (): Promise<DuState> => {
    try {
      const target = (multi.driverFor(currentId()) as DriverLike | null)?.getLastFolder() || outDir
      if (!existsSync(target)) mkdirSync(target, { recursive: true })
      await shell.openPath(target)
    } catch (err) {
      flog.warn(`ouverture dossier : ${(err as Error).message}`)
    }
    return state()
  })
  ipcMain.handle(DU.clearLog, (): DuState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    push()
    return state()
  })

  flog.info('module Dump prêt (multi-comptes)')

  // ---- Remote settings (phone): the scalar options only; lists stay on the PC page.
  sbSettings.register('dump', {
    fields: () => [
      { kind: 'text', key: 'channelId', label: 'ID du salon, MP ou groupe', labelEn: 'Channel, DM or group ID', max: 25 },
      { kind: 'number', key: 'limit', label: 'Messages max (0 = tout)', labelEn: 'Max messages (0 = all)', min: 0, max: 100000, step: 1 },
      { kind: 'toggle', key: 'html', label: 'Créer aussi une version HTML', labelEn: 'Also write an HTML version' },
      { kind: 'toggle', key: 'attachments', label: 'Inclure les pièces jointes', labelEn: 'Include attachments' }
    ],
    getValues: (accountId) => {
      const c = store.getConfig(accountId)
      return { channelId: c.channelId, limit: c.limit, html: c.html, attachments: c.attachments }
    },
    setValue: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: value } as Partial<DuConfig>)
      ;(multi.driverFor(accountId) as DriverLike | null)?.setConfig(store.getConfig(accountId))
      sendIfSelected(accountId)
    }
  })

  return () => {
    sbSettings.unregister('dump')
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(DU.getState)
    ipcMain.removeHandler(DU.setAccount)
    ipcMain.removeHandler(DU.connect)
    ipcMain.removeHandler(DU.disconnect)
    ipcMain.removeHandler(DU.setConfig)
    ipcMain.removeHandler(DU.run)
    ipcMain.removeHandler(DU.stop)
    ipcMain.removeHandler(DU.openFolder)
    ipcMain.removeHandler(DU.clearLog)
  }
}
