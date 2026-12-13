import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { AM, type AmAccountRef, type AmLink, type AmNewTask, type AmState, type AmTask } from '@shared/automsg'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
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

  const driver = new (AutoMsgDriver as unknown as { new (): DriverLike })()
  const timers = new Map<string, ReturnType<typeof setInterval>>()

  let link: AmLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: AmState['logs'] = []

  const accounts = (): AmAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): AmState => ({ link, tag, error, accountId: currentId(), accounts: accounts(), tasks: cur(), logs })

  const push = (): void => {
    getWindow()?.webContents.send(AM.event, state())
  }
  const addLog = (level: string, text: string): void => {
    logs = [{ level, text, at: Date.now() }, ...logs].slice(0, MAX_LOGS)
  }

  const fireTask = async (id: string): Promise<void> => {
    const t = cur().find((x) => x.id === id)
    if (!t || !t.running) return
    const r = await driver.send(t.channelId, t.message)
    if (r.ok) {
      t.sent += 1
      t.error = null
    } else {
      t.error = r.error ?? 'échec'
      addLog('warn', `tâche ${t.channelId} : ${t.error}`)
    }
    push()
  }

  const startTimer = (t: AmTask): void => {
    stopTimer(t.id)
    t.running = true
    timers.set(
      t.id,
      setInterval(() => void fireTask(t.id), Math.max(MIN_INTERVAL, t.intervalSeconds) * 1000)
    )
    void fireTask(t.id)
  }
  const stopTimer = (id: string): void => {
    const h = timers.get(id)
    if (h) {
      clearInterval(h)
      timers.delete(id)
    }
    const t = cur().find((x) => x.id === id)
    if (t) t.running = false
  }
  const stopAllTimers = (): void => {
    for (const id of [...timers.keys()]) stopTimer(id)
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    if (s.link !== 'online') stopAllTimers()
    push()
  })
  driver.on('log', (l) => {
    addLog(l.level, l.text)
    push()
  })

  const consumer = makeConsumer({
    id: 'automsg',
    nameKey: 'mod.automsg.name',
    getActivity: () => ({ count: tasksFor(currentId()).reduce((n, t) => n + (t.sent || 0), 0), labelKey: 'sbact.sent' }),
    driver,
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      // Stop the previous account's tasks before switching: their timers must
      // never fire on the newly selected account.
      stopAllTimers()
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

  ipcMain.handle(AM.getState, (): AmState => state())
  ipcMain.handle(AM.setAccount, (_e, id: string | null): AmState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(AM.connect, async (): Promise<AmState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(AM.disconnect, (): AmState => {
    stopAllTimers()
    consumer.disconnect()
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
    stopTimer(String(id))
    setCur(cur().filter((t) => t.id !== String(id)))
    save()
    return state()
  })
  ipcMain.handle(AM.startTask, (_e, id: string): AmState => {
    const t = cur().find((x) => x.id === String(id))
    if (t && link === 'online') startTimer(t)
    return state()
  })
  ipcMain.handle(AM.stopTask, (_e, id: string): AmState => {
    stopTimer(String(id))
    return state()
  })
  ipcMain.handle(AM.stopAll, (): AmState => {
    stopAllTimers()
    return state()
  })
  ipcMain.handle(AM.clearLog, (): AmState => {
    logs = []
    return state()
  })

  flog.info('module Auto Message Sender prêt (config par compte)')

  return () => {
    stopAllTimers()
    try {
      consumer.dispose()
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
