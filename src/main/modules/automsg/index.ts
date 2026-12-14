import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { AM, type AmAccountRef, type AmLink, type AmNewTask, type AmState, type AmTask } from '@shared/automsg'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import AutoMsgDriver from './send.js'

const flog = moduleLog('automsg')
const MAX_LOGS = 60
const MIN_INTERVAL = 5
/** Store key for tasks added while no account is selected. */
const NO_ACCOUNT = '_none'

interface StatusEvent {
  link: AmLink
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
  send(channelId: string, message: string): Promise<{ ok: boolean; error?: string }>
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

/** What is saved for a task (runtime fields like running/sent are not). */
interface SavedTask {
  id: string
  channelId: string
  message: string
  intervalSeconds: number
}
/** Local stored shape: the shared types have no config object for this module. */
interface Stored {
  tasks: SavedTask[]
}

function cleanTasks(arr: unknown): SavedTask[] {
  if (!Array.isArray(arr)) return []
  return arr
    .filter((t) => t && typeof t === 'object')
    .map((t: Record<string, unknown>) => ({
      id: String(t.id || randomUUID()),
      channelId: String(t.channelId ?? '').trim(),
      message: String(t.message ?? ''),
      intervalSeconds: Math.max(MIN_INTERVAL, Number(t.intervalSeconds) || MIN_INTERVAL)
    }))
}

export function setupAutoMsg(getWindow: () => BrowserWindow | null): () => void {
  const file = join(app.getPath('userData'), 'automsg', 'config.json')

  // Read the legacy flat file BEFORE the store rewrites it: it kept `tasks`
  // at the top level, which the store's own migration does not know about.
  let legacy: { id: string | null; tasks: SavedTask[] } | null = null
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (raw && typeof raw === 'object' && !raw.accounts && Array.isArray(raw.tasks)) {
        legacy = { id: typeof raw.accountId === 'string' ? raw.accountId : null, tasks: cleanTasks(raw.tasks) }
      }
    }
  } catch {
    /* the store logs unreadable configs itself */
  }

  // Per-account tasks (hub rework, Option B): each account has its own list.
  const store = createPerAccountStore<Stored>({
    module: 'automsg',
    defaults: { tasks: [] },
    sanitize: (c) => ({ tasks: cleanTasks(c.tasks) })
  })
  if (legacy && legacy.tasks.length) {
    store.setConfig(legacy.id || NO_ACCOUNT, { tasks: legacy.tasks })
    flog.info('tâches migrées vers le format par compte')
  }

  const currentId = (): string | null => store.getCurrentAccountId()
  const keyOf = (id: string | null): string => id || NO_ACCOUNT

  // Live tasks (with running/sent/error), per account, built from the store.
  const live = new Map<string, AmTask[]>()
  const tasksFor = (id: string | null): AmTask[] => {
    const k = keyOf(id)
    let list = live.get(k)
    if (!list) {
      list = store.getConfig(k).tasks.map((t) => ({ ...t, running: false, sent: 0, error: null }))
      live.set(k, list)
    }
    return list
  }
  const cur = (): AmTask[] => tasksFor(currentId())
  const setCur = (list: AmTask[]): void => {
    live.set(keyOf(currentId()), list)
  }
  const save = (): void => {
    store.setConfig(keyOf(currentId()), {
      tasks: cur().map((t) => ({ id: t.id, channelId: t.channelId, message: t.message, intervalSeconds: t.intervalSeconds }))
    })
  }

  // Logs + senders + timers, all kept per account so every connected account
  // fires its own tasks on its own login at once (hub rework, Phase 3).
  const logsByAcct = new Map<string, AmState['logs']>()
  const logsFor = (id: string | null): AmState['logs'] => logsByAcct.get(keyOf(id)) ?? []
  // One timer map per account key; task ids are unique within an account.
  const timersByAcct = new Map<string, Map<string, ReturnType<typeof setInterval>>>()
  const timersFor = (key: string): Map<string, ReturnType<typeof setInterval>> => {
    let m = timersByAcct.get(key)
    if (!m) {
      m = new Map()
      timersByAcct.set(key, m)
    }
    return m
  }

  const accounts = (): AmAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): AmState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as AmLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      tasks: cur(),
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(AM.event, state())
  }
  const sendIfSelected = (id: string | null): void => {
    if (keyOf(id) === keyOf(currentId())) push()
  }
  const addLog = (accountId: string | null, level: string, text: string): void => {
    const k = keyOf(accountId)
    logsByAcct.set(k, [{ level, text, at: Date.now() }, ...(logsByAcct.get(k) ?? [])].slice(0, MAX_LOGS))
  }

  const fireTask = async (accountId: string, taskId: string): Promise<void> => {
    const t = tasksFor(accountId).find((x) => x.id === taskId)
    if (!t || !t.running) return
    const d = multi.driverFor(accountId) as DriverLike | null
    if (!d) return
    const r = await d.send(t.channelId, t.message)
    if (r.ok) {
      t.sent += 1
      t.error = null
      multi.refresh()
    } else {
      t.error = r.error ?? 'échec'
      addLog(accountId, 'warn', `tâche ${t.channelId} : ${t.error}`)
    }
    sendIfSelected(accountId)
  }

  const startTimer = (accountId: string, t: AmTask): void => {
    stopTimer(accountId, t.id)
    t.running = true
    timersFor(accountId).set(
      t.id,
      setInterval(() => void fireTask(accountId, t.id), Math.max(MIN_INTERVAL, t.intervalSeconds) * 1000)
    )
    void fireTask(accountId, t.id)
  }
  const stopTimer = (accountId: string | null, id: string): void => {
    const k = keyOf(accountId)
    const m = timersByAcct.get(k)
    const h = m?.get(id)
    if (h) {
      clearInterval(h)
      m?.delete(id)
    }
    const t = tasksFor(accountId).find((x) => x.id === id)
    if (t) t.running = false
  }
  const stopAllTimersFor = (accountId: string | null): void => {
    const m = timersByAcct.get(keyOf(accountId))
    if (m) for (const id of [...m.keys()]) stopTimer(accountId, id)
  }
  const stopEveryTimer = (): void => {
    for (const k of [...timersByAcct.keys()]) stopAllTimersFor(k === NO_ACCOUNT ? null : k)
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (AutoMsgDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      addLog(id, l.level, l.text)
      sendIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<Stored>({
    id: 'automsg',
    nameKey: 'mod.automsg.name',
    store,
    createDriver,
    getActivity: (id) => ({ count: tasksFor(id).reduce((n, t) => n + (t.sent || 0), 0), labelKey: 'sbact.sent' }),
    onActiveChange: (id, _driver, on) => {
      // When an account disconnects, stop its own task timers (they must not
      // keep firing on a dropped login).
      if (!on) stopAllTimersFor(id)
    },
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      if (l !== 'online') stopAllTimersFor(id)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  ipcMain.handle(AM.getState, (): AmState => state())
  ipcMain.handle(AM.setAccount, (_e, id: string | null): AmState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(AM.connect, async (): Promise<AmState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(AM.disconnect, (): AmState => {
    const id = currentId()
    stopAllTimersFor(id)
    void multi.setEnabledFor(id, false)
    return state()
  })
  ipcMain.handle(AM.addTask, (_e, task: AmNewTask): AmState => {
    setCur([
      ...cur(),
      {
        id: randomUUID(),
        channelId: String(task.channelId).trim(),
        message: String(task.message),
        intervalSeconds: Math.max(MIN_INTERVAL, Number(task.intervalSeconds) || MIN_INTERVAL),
        running: false,
        sent: 0,
        error: null
      }
    ])
    save()
    return state()
  })
  ipcMain.handle(AM.removeTask, (_e, id: string): AmState => {
    stopTimer(currentId(), String(id))
    setCur(cur().filter((t) => t.id !== String(id)))
    save()
    return state()
  })
  ipcMain.handle(AM.startTask, (_e, id: string): AmState => {
    const acc = currentId()
    const t = cur().find((x) => x.id === String(id))
    if (t && acc && multi.isActiveFor(acc)) startTimer(acc, t)
    return state()
  })
  ipcMain.handle(AM.stopTask, (_e, id: string): AmState => {
    stopTimer(currentId(), String(id))
    return state()
  })
  ipcMain.handle(AM.stopAll, (): AmState => {
    stopAllTimersFor(currentId())
    return state()
  })
  ipcMain.handle(AM.clearLog, (): AmState => {
    logsByAcct.set(keyOf(currentId()), [])
    return state()
  })

  flog.info('module Auto Message Sender prêt (multi-comptes)')

  return () => {
    stopEveryTimer()
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(AM.getState)
    ipcMain.removeHandler(AM.setAccount)
    ipcMain.removeHandler(AM.connect)
    ipcMain.removeHandler(AM.disconnect)
    ipcMain.removeHandler(AM.addTask)
    ipcMain.removeHandler(AM.removeTask)
    ipcMain.removeHandler(AM.startTask)
    ipcMain.removeHandler(AM.stopTask)
    ipcMain.removeHandler(AM.stopAll)
    ipcMain.removeHandler(AM.clearLog)
  }
}
