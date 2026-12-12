import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { AM, type AmAccountRef, type AmLink, type AmNewTask, type AmState, type AmTask } from '@shared/automsg'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import AutoMsgDriver from './send.js'

const flog = moduleLog('automsg')
const MAX_LOGS = 60
const MIN_INTERVAL = 5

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

export function setupAutoMsg(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'automsg')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let tasks: AmTask[] = []
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (Array.isArray(raw.tasks)) {
        tasks = raw.tasks.map((t: AmTask) => ({
          id: String(t.id),
          channelId: String(t.channelId),
          message: String(t.message),
          intervalSeconds: Math.max(MIN_INTERVAL, Number(t.intervalSeconds) || MIN_INTERVAL),
          running: false,
          sent: 0,
          error: null
        }))
      }
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      const persistTasks = tasks.map((t) => ({
        id: t.id,
        channelId: t.channelId,
        message: t.message,
        intervalSeconds: t.intervalSeconds
      }))
      writeFileSync(file, JSON.stringify({ accountId, tasks: persistTasks }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (AutoMsgDriver as unknown as { new (): DriverLike })()
  const timers = new Map<string, ReturnType<typeof setInterval>>()

  let link: AmLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: AmState['logs'] = []

  const accounts = (): AmAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): AmState => ({ link, tag, error, accountId, accounts: accounts(), tasks, logs })

  const push = (): void => {
    getWindow()?.webContents.send(AM.event, state())
  }
  const addLog = (level: string, text: string): void => {
    logs = [{ level, text, at: Date.now() }, ...logs].slice(0, MAX_LOGS)
  }

  const fireTask = async (id: string): Promise<void> => {
    const t = tasks.find((x) => x.id === id)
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
    const t = tasks.find((x) => x.id === id)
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
    driver,
    getAccountId: () => accountId,
    setAccountId: (id) => {
      accountId = id
      save()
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
    tasks = [
      ...tasks,
      {
        id: randomUUID(),
        channelId: String(task.channelId).trim(),
        message: String(task.message),
        intervalSeconds: Math.max(MIN_INTERVAL, Number(task.intervalSeconds) || MIN_INTERVAL),
        running: false,
        sent: 0,
        error: null
      }
    ]
    save()
    return state()
  })
  ipcMain.handle(AM.removeTask, (_e, id: string): AmState => {
    stopTimer(String(id))
    tasks = tasks.filter((t) => t.id !== String(id))
    save()
    return state()
  })
  ipcMain.handle(AM.startTask, (_e, id: string): AmState => {
    const t = tasks.find((x) => x.id === String(id))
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

  flog.info('module Auto Message Sender prêt')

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
