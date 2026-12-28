import { BrowserWindow, ipcMain } from 'electron'
import { AFK, AFK_DEFAULT_CONFIG, AFK_EXAMPLES_EN, type AfkAccountRef, type AfkConfig, type AfkLink, type AfkLog, type AfkState } from '@shared/afk'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { readSettings } from '../../store'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { sbSettings } from '../../selfbot/settings'
import AfkDriver from './afk.js'

const flog = moduleLog('afk')
const MAX_LOGS = 80

interface StatusEvent {
  link: AfkLink
  tag: string | null
  error: string | null
}
interface ReplyEvent {
  author: string
  content: string
  replied: boolean
  at: number
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: AfkConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'reply', cb: (r: ReplyEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

interface Activity {
  repliedCount: number
  logs: AfkLog[]
}

export function setupAfk(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config + enabled (hub rework, Option B): each account keeps its
  // own AFK settings and reply history.
  const store = createPerAccountStore<AfkConfig>({
    module: 'afk',
    // getters: the example texts follow the language until the user saves some
    defaults: {
      ...AFK_DEFAULT_CONFIG,
      get responses(): string[] {
        return [...(readSettings().lang === 'en' ? AFK_EXAMPLES_EN : AFK_DEFAULT_CONFIG).responses]
      },
      get subtext(): string {
        return (readSettings().lang === 'en' ? AFK_EXAMPLES_EN : AFK_DEFAULT_CONFIG).subtext
      }
    }
  })

  // Reply activity, kept per account in memory (reset on restart).
  const activity = new Map<string, Activity>()
  const actFor = (id: string | null): Activity => {
    if (!id) return { repliedCount: 0, logs: [] }
    let a = activity.get(id)
    if (!a) {
      a = { repliedCount: 0, logs: [] }
      activity.set(id, a)
    }
    return a
  }

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): AfkAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): AfkState => {
    const id = currentId()
    const a = actFor(id)
    const st = multi.statusFor(id)
    return {
      link: st.link as AfkLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      enabled: store.getEnabled(id),
      config: store.getConfig(id),
      repliedCount: a.repliedCount,
      logs: a.logs
    }
  }

  const send = (): void => {
    getWindow()?.webContents.send(AFK.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) send()
  }

  // One driver per account (Phase 3), AFK replying on each enabled account.
  const createDriver = (id: string): DriverLike => {
    const driver = new (AfkDriver as unknown as { new (): DriverLike })()
    driver.on('reply', (r) => {
      const a = actFor(id)
      if (r.replied) a.repliedCount += 1
      a.logs = [{ author: r.author, content: r.content, replied: r.replied, at: r.at }, ...a.logs].slice(0, MAX_LOGS)
      sendIfSelected(id)
      multi.refresh()
    })
    driver.on('log', (l) => {
      if (l.level === 'error') flog.error(l.text)
      else if (l.level === 'warn') flog.warn(l.text)
      else flog.info(l.text)
    })
    return driver
  }

  const multi = makeMultiConsumer<AfkConfig>({
    id: 'afk',
    nameKey: 'mod.afk.name',
    store,
    createDriver,
    onAttach: (id, driver) => (driver as DriverLike).setConfig(store.getConfig(id)),
    onActiveChange: (_id, driver, on) => (driver as DriverLike).setEnabled(on),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    },
    getActivity: (id) => ({ count: actFor(id).repliedCount, labelKey: 'sbact.replied' })
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(AFK.getState, (): AfkState => state())
  ipcMain.handle(AFK.setAccount, (_e, id: string | null): AfkState => {
    store.setCurrentAccountId(id || null)
    send()
    return state()
  })
  ipcMain.handle(AFK.connect, async (): Promise<AfkState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(AFK.disconnect, (): AfkState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(AFK.setEnabled, async (_e, on: boolean): Promise<AfkState> => {
    await multi.setEnabledFor(currentId(), !!on)
    return state()
  })
  ipcMain.handle(AFK.setConfig, (_e, patch: Partial<AfkConfig>): AfkState => {
    // Config only, as before: editing settings never re-applies the status.
    const next = store.patchConfig(currentId(), patch || {})
    const d = multi.driverFor(currentId()) as DriverLike | null
    if (d) d.setConfig(next)
    send()
    return state()
  })
  ipcMain.handle(AFK.clearLog, (): AfkState => {
    const a = actFor(currentId())
    a.logs = []
    a.repliedCount = 0
    send()
    return state()
  })

  // ---- Remote settings (phone): a flat, per-account view of the scalar config.
  // The responses list stays on the AFK page (list editing is richer there).
  sbSettings.register('afk', {
    fields: () => [
      { kind: 'text', key: 'subtext', label: 'Sous-texte', labelEn: 'Subtext', max: 80 },
      { kind: 'toggle', key: 'dmOnly', label: 'Répondre en MP seulement', labelEn: 'Reply in DMs only' },
      { kind: 'number', key: 'cooldownMinutes', label: 'Délai entre réponses (min)', labelEn: 'Reply cooldown (min)', min: 0, max: 1440, step: 1 },
      { kind: 'number', key: 'deleteAfterMinutes', label: 'Supprimer la réponse après (min, 0 = garder)', labelEn: 'Delete reply after (min, 0 = keep)', min: 0, max: 1440, step: 1 },
      {
        kind: 'select',
        key: 'afkStatus',
        label: 'Statut pendant l’AFK',
        labelEn: 'Status while AFK',
        options: [
          { value: 'online', label: 'En ligne', labelEn: 'Online' },
          { value: 'idle', label: 'Absent', labelEn: 'Idle' },
          { value: 'dnd', label: 'Ne pas déranger', labelEn: 'Do not disturb' },
          { value: 'invisible', label: 'Invisible', labelEn: 'Invisible' }
        ]
      },
      {
        kind: 'select',
        key: 'returnStatus',
        label: 'Statut au retour',
        labelEn: 'Status on return',
        options: [
          { value: 'online', label: 'En ligne', labelEn: 'Online' },
          { value: 'idle', label: 'Absent', labelEn: 'Idle' },
          { value: 'dnd', label: 'Ne pas déranger', labelEn: 'Do not disturb' },
          { value: 'invisible', label: 'Invisible', labelEn: 'Invisible' }
        ]
      },
      { kind: 'toggle', key: 'webhookEnabled', label: 'Relai webhook', labelEn: 'Webhook relay' },
      { kind: 'text', key: 'webhookUrl', label: 'URL du webhook', labelEn: 'Webhook URL', max: 200 }
    ],
    getValues: (accountId) => {
      const c = store.getConfig(accountId)
      return {
        subtext: c.subtext,
        dmOnly: c.dmOnly,
        cooldownMinutes: c.cooldownMinutes,
        deleteAfterMinutes: c.deleteAfterMinutes,
        afkStatus: c.afkStatus,
        returnStatus: c.returnStatus,
        webhookEnabled: c.webhookEnabled,
        webhookUrl: c.webhookUrl
      }
    },
    setValue: (accountId, key, value) => {
      const next = store.patchConfig(accountId, { [key]: value } as Partial<AfkConfig>)
      const d = multi.driverFor(accountId) as DriverLike | null
      if (d) d.setConfig(next)
      sendIfSelected(accountId)
    }
  })

  flog.info('module AFK prêt (multi-comptes)')

  return () => {
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    sbSettings.unregister('afk')
    ipcMain.removeHandler(AFK.getState)
    ipcMain.removeHandler(AFK.setAccount)
    ipcMain.removeHandler(AFK.connect)
    ipcMain.removeHandler(AFK.disconnect)
    ipcMain.removeHandler(AFK.setEnabled)
    ipcMain.removeHandler(AFK.setConfig)
    ipcMain.removeHandler(AFK.clearLog)
  }
}
