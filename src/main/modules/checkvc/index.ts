import { BrowserWindow, ipcMain } from 'electron'
import { CV, type CvAccountRef, type CvLink, type CvResult, type CvState } from '@shared/checkvc'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import CheckVcDriver from './vc.js'

const flog = moduleLog('checkvc')
const MAX_LOGS = 60

interface StatusEvent {
  link: CvLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  check(userId: string): Promise<{ ok: boolean; error?: string; result?: CvResult }>
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

export function setupCheckVc(getWindow: () => BrowserWindow | null): () => void {
  // Per-account store (hub rework, Option B). This script has no saved
  // settings of its own: the store only keeps the selected account, in the
  // same file format as every other module.
  const store = createPerAccountStore<Record<string, never>>({ module: 'checkvc', defaults: {} })
  const currentId = (): string | null => store.getCurrentAccountId()

  const driver = new (CheckVcDriver as unknown as { new (): DriverLike })()

  let link: CvLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let result: CvResult | null = null
  let checking = false
  let logs: CvState['logs'] = []

  const accounts = (): CvAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): CvState => ({ link, tag, error, accountId: currentId(), accounts: accounts(), result, checking, logs })

  const push = (): void => {
    getWindow()?.webContents.send(CV.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    push()
  })
  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })

  const consumer = makeConsumer({
    id: 'checkvc',
    nameKey: 'mod.checkvc.name',
    driver,
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
    },
    onStatus: (l, tg, err) => {
      link = l
      tag = tg
      error = err
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      push()
    }
  })

  ipcMain.handle(CV.getState, (): CvState => state())
  ipcMain.handle(CV.setAccount, (_e, id: string | null): CvState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(CV.connect, async (): Promise<CvState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(CV.disconnect, (): CvState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(CV.check, async (_e, userId: string) => {
    checking = true
    push()
    const r = await driver.check(String(userId))
    checking = false
    if (r.ok && r.result) result = r.result
    push()
    return { ok: r.ok, error: r.error }
  })
  ipcMain.handle(CV.clearLog, (): CvState => {
    logs = []
    return state()
  })

  flog.info('module Check VC prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(CV.getState)
    ipcMain.removeHandler(CV.setAccount)
    ipcMain.removeHandler(CV.connect)
    ipcMain.removeHandler(CV.disconnect)
    ipcMain.removeHandler(CV.check)
    ipcMain.removeHandler(CV.clearLog)
  }
}
