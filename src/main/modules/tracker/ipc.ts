import { readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron'
import { INVOKE, type DiagnosticsReport, type FileResult, type InvokeChannel, type InvokePayload, type InvokeResult, type IpcError } from '@tracker-shared/ipc'
import { translate } from '@tracker-shared/i18n'
import type { LabService } from './labService'
import type { ReminderScheduler, Notifier } from './scheduler'
import { isTrustedSender, parsePayload, validateExternalUrl, validateShortcutPath } from './security'
import type { AppStateService } from './state'
import { sanitizedReport } from './diagnostics'
import { isMuted } from '../notifications'

// OCR (tesseract.js) is not wired into the suite yet; screenshot import is
// disabled and surfaces a clear message. Paste-text import still works.
async function recognizeQuestImage(_dataUrl: string): Promise<string> {
  throw new Error('Screenshot OCR is not available in Darling yet, paste the quest text instead.')
}

export interface IpcDeps {
  svc: AppStateService
  lab: LabService
  scheduler: ReminderScheduler
  notify: Notifier
  getWindow: () => BrowserWindow | null
  devUrl: string | undefined
  meta: () => InvokeResult['state:get']['meta']
  diagnostics: () => DiagnosticsReport
  homeDir: string
}

type Handlers = { [C in InvokeChannel]: (payload: InvokePayload<C>) => Promise<InvokeResult[C]> | InvokeResult[C] }

const MAX_IMPORT_BYTES = 5 * 1024 * 1024
const MAX_IMAGE_BYTES = 512 * 1024

const IMAGE_MAGIC: [string, number[]][] = [
  ['image/png', [0x89, 0x50, 0x4e, 0x47]],
  ['image/jpeg', [0xff, 0xd8, 0xff]],
  ['image/gif', [0x47, 0x49, 0x46, 0x38]],
  ['image/webp', [0x52, 0x49, 0x46, 0x46]]
]

async function readJsonFile(win: BrowserWindow | null, title: string): Promise<{ data: unknown; path: string } | FileResult> {
  const opts = { title, properties: ['openFile' as const], filters: [{ name: 'JSON', extensions: ['json'] }] }
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  const file = res.filePaths[0]
  if (res.canceled || !file) return { ok: false, reason: 'cancelled' }
  const info = await stat(file)
  if (info.size > MAX_IMPORT_BYTES) return { ok: false, reason: 'invalid', message: 'File is larger than 5 MB' }
  try {
    return { data: JSON.parse(await readFile(file, 'utf8')) as unknown, path: file }
  } catch {
    return { ok: false, reason: 'invalid', message: 'File is not valid JSON' }
  }
}

async function saveTextFile(win: BrowserWindow | null, defaultName: string, content: string): Promise<FileResult> {
  const opts = { defaultPath: defaultName, filters: [{ name: 'JSON', extensions: ['json'] }] }
  const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
  if (res.canceled || !res.filePath) return { ok: false, reason: 'cancelled' }
  await writeFile(res.filePath, content, 'utf8')
  return { ok: true, path: res.filePath }
}

function stamp(): string {
  return new Date().toISOString().slice(0, 10)
}

export function registerIpc(deps: IpcDeps): void {
  const { svc, lab } = deps
  const lang = () => svc.get().settings.language

  const handlers: Handlers = {
    'state:get': () => ({ state: svc.get(), meta: deps.meta() }),
    'quest:save': (q) => svc.saveQuest(q),
    'quest:delete': (id) => svc.deleteQuest(id),
    'quests:clear': () => svc.clearQuests(),
    'session:save': (s) => svc.saveSession(s),
    'session:delete': (id) => svc.deleteSession(id),
    'template:save': (t) => svc.saveTemplate(t),
    'template:delete': (id) => svc.deleteTemplate(id),
    'settings:update': (patch) => svc.updateSettings(patch),
    'settings:reset': () => svc.resetSettings(),
    'reminder:snooze': ({ key, minutes }) => svc.snoozeReminder(key, minutes),
    'reminder:handle': ({ key }) => svc.handleReminder(key),
    'reminder:preview': () => ({
      shown: deps.notify(translate(lang(), 'notif.preview.title'), translate(lang(), 'notif.preview.body')),
      muted: isMuted('tracker')
    }),
    'data:export': async () =>
      saveTextFile(deps.getWindow(), `quest-manager-export-${stamp()}.json`, JSON.stringify(svc.exportData(), null, 2)),
    'data:import': async ({ mode }) => {
      const r = await readJsonFile(deps.getWindow(), 'Import quest data')
      if (!('data' in r)) return r
      try {
        const { summary } = svc.importData(r.data, mode)
        return { ok: true, path: r.path, summary }
      } catch (err) {
        return { ok: false, reason: 'invalid', message: firstLine(err) }
      }
    },
    'import:ocr': async ({ dataUrl }) => ({ text: await recognizeQuestImage(dataUrl) }),
    'external:open': async (url) => {
      const err = validateExternalUrl(url)
      if (err) throw new Error(err)
      await shell.openExternal(url)
      return { opened: true }
    },
    'clipboard:write': (text) => {
      clipboard.writeText(text)
      return { ok: true }
    },
    'shortcut:pick': async () => {
      const win = deps.getWindow()
      const opts = {
        title: 'Choose a game executable or shortcut',
        properties: ['openFile' as const, 'dontAddToRecent' as const],
        filters: [{ name: 'Programs and shortcuts', extensions: ['exe', 'lnk'] }]
      }
      const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
      const file = res.filePaths[0]
      if (res.canceled || !file) return { path: null }
      const err = validateShortcutPath(file)
      return err ? { path: null, error: err } : { path: file }
    },
    'shortcut:launch': async (id) => {
      const sc = svc.get().settings.launchShortcuts.find((s) => s.id === id)
      if (!sc) return { ok: false, error: 'Shortcut not found' }
      const err = validateShortcutPath(sc.path)
      if (err) return { ok: false, error: err }
      // shell.openPath starts the file with its default handler; no arguments are passed.
      const res = await shell.openPath(sc.path)
      return res ? { ok: false, error: res } : { ok: true }
    },
    'image:pick': async () => {
      const win = deps.getWindow()
      const opts = {
        title: 'Choose a reward image',
        properties: ['openFile' as const],
        filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }]
      }
      const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
      const file = res.filePaths[0]
      if (res.canceled || !file) return { dataUrl: null }
      const info = await stat(file)
      if (info.size > MAX_IMAGE_BYTES) return { dataUrl: null, error: 'Image must be 512 KB or smaller' }
      const buf = await readFile(file)
      const mime = IMAGE_MAGIC.find(([, sig]) => sig.every((b, i) => buf[i] === b))?.[0]
      if (!mime) return { dataUrl: null, error: 'Unsupported image format' }
      return { dataUrl: `data:${mime};base64,${buf.toString('base64')}` }
    },
    'diagnostics:run': () => deps.diagnostics(),
    'diagnostics:export': async () =>
      saveTextFile(
        deps.getWindow(),
        `quest-manager-diagnostics-${stamp()}.json`,
        sanitizedReport(deps.diagnostics(), [path.basename(deps.homeDir)])
      ),
    'lab:get': () => lab.get(),
    'lab:save-quest': (q) => lab.saveQuest(q),
    'lab:delete-quest': (id) => lab.deleteQuest(id),
    'lab:set-clock': ({ simNow }) => lab.setClock(simNow),
    'lab:advance': ({ minutes }) => lab.advance(minutes),
    'lab:progress-tick': () => lab.progressTick(),
    'lab:reset': () => lab.reset(),
    'lab:load-scenario': (id) => lab.loadScenario(id),
    'lab:test-notification': (id) => ({ ...lab.testNotification(id), muted: isMuted('tracker') }),
    'lab:export': async () =>
      saveTextFile(deps.getWindow(), `lab-fixture-${stamp()}.json`, JSON.stringify(lab.exportFixture(), null, 2)),
    'lab:import': async () => {
      const r = await readJsonFile(deps.getWindow(), 'Import Lab fixture')
      if (!('data' in r)) return r
      try {
        const s = lab.importFixture(r.data)
        return { ok: true, path: r.path, summary: `${s.quests.length} synthetic quest(s)` }
      } catch (err) {
        return { ok: false, reason: 'invalid', message: firstLine(err) }
      }
    }
  }

  for (const channel of Object.keys(INVOKE) as InvokeChannel[]) {
    ipcMain.handle(channel, async (event, payload: unknown): Promise<unknown> => {
      const win = deps.getWindow()
      const trusted =
        event.senderFrame !== null &&
        event.senderFrame === event.sender.mainFrame &&
        isTrustedSender(
          { senderId: event.sender.id, frameUrl: event.senderFrame?.url },
          win && !win.isDestroyed() ? win.webContents.id : null,
          deps.devUrl
        )
      if (!trusted) return ipcError('Untrusted IPC sender')
      try {
        const data = parsePayload(INVOKE[channel], payload)
        return await (handlers[channel] as (p: unknown) => unknown)(data)
      } catch (err) {
        return ipcError(firstLine(err))
      }
    })
  }
}

function ipcError(message: string): IpcError {
  return { __ipcError: true, message }
}

function firstLine(err: unknown): string {
  if (err && typeof err === 'object' && 'issues' in err && Array.isArray((err as { issues: unknown[] }).issues)) {
    const issue = (err as { issues: { path: (string | number)[]; message: string }[] }).issues[0]
    if (issue) return `Validation failed at ${issue.path.join('.') || '(root)'}: ${issue.message}`
  }
  return (err instanceof Error ? err.message : String(err)).split('\n')[0]!.slice(0, 300)
}
