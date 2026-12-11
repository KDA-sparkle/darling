import { app, BrowserWindow, ipcMain } from 'electron'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  WH,
  WEBHOOK_RE,
  toWebhookBody,
  type WhHook,
  type WhLogEntry,
  type WhMessage,
  type WhState
} from '@shared/webhookstudio'
import { moduleLog } from '../../logging'

const flog = moduleLog('webhookstudio')
const MAX_LOG = 50

export function setupWebhookStudio(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'webhooks')
  const storePath = join(dir, 'store.json')

  let hooks: WhHook[] = []
  const log: WhLogEntry[] = []

  try {
    mkdirSync(dir, { recursive: true })
    if (existsSync(storePath)) {
      const raw = JSON.parse(readFileSync(storePath, 'utf8')) as { hooks?: WhHook[] }
      if (raw && Array.isArray(raw.hooks)) hooks = raw.hooks
    }
  } catch {
    /* start empty */
  }

  const persist = (): void => {
    try {
      writeFileSync(storePath, JSON.stringify({ hooks }, null, 2), 'utf8')
    } catch {
      /* best-effort */
    }
  }
  const state = (): WhState => ({ hooks, log })
  const push = (): WhState => {
    const s = state()
    getWindow()?.webContents.send(WH.event, s)
    return s
  }

  const addLog = (hook: WhHook, ok: boolean, status: number | null, error: string | null, snippet: string): void => {
    log.unshift({
      id: randomUUID(),
      hookId: hook.id,
      hookName: hook.name,
      ok,
      status,
      error,
      snippet: snippet.slice(0, 80),
      at: Date.now()
    })
    if (log.length > MAX_LOG) log.length = MAX_LOG
  }

  const post = async (hook: WhHook, body: Record<string, unknown>, snippet: string): Promise<{ ok: boolean; error?: string }> => {
    try {
      const r = await fetch(hook.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      })
      if (r.ok) {
        addLog(hook, true, r.status, null, snippet)
        flog.info(`envoi OK → ${hook.name} (${r.status})`)
        push()
        return { ok: true }
      }
      const text = await r.text().catch(() => '')
      const err = `HTTP ${r.status} ${text.slice(0, 160)}`
      addLog(hook, false, r.status, err, snippet)
      flog.warn(`envoi échoué → ${hook.name} : ${err}`)
      push()
      return { ok: false, error: err }
    } catch (e) {
      const err = (e as Error).message
      addLog(hook, false, null, err, snippet)
      flog.error(`envoi erreur → ${hook.name} : ${err}`)
      push()
      return { ok: false, error: err }
    }
  }

  ipcMain.handle(WH.getState, (): WhState => state())

  ipcMain.handle(WH.save, (_e, name: string, url: string, id?: string | null): WhState => {
    const trimmed = (url ?? '').trim()
    const label = (name ?? '').trim() || 'Webhook'
    if (!WEBHOOK_RE.test(trimmed)) {
      // keep state unchanged; renderer validates too, this is a safety net
      return state()
    }
    if (id) {
      hooks = hooks.map((h) => (h.id === id ? { ...h, name: label, url: trimmed } : h))
    } else {
      hooks = [{ id: randomUUID(), name: label, url: trimmed, createdAt: Date.now() }, ...hooks]
    }
    persist()
    flog.info(`webhook enregistré : ${label}`)
    return push()
  })

  ipcMain.handle(WH.remove, (_e, id: string): WhState => {
    hooks = hooks.filter((h) => h.id !== id)
    persist()
    return push()
  })

  ipcMain.handle(WH.send, async (_e, hookId: string, msg: WhMessage): Promise<{ ok: boolean; error?: string }> => {
    const hook = hooks.find((h) => h.id === hookId)
    if (!hook) return { ok: false, error: 'hook-introuvable' }
    let body: Record<string, unknown>
    try {
      body = toWebhookBody(msg)
    } catch (e) {
      return { ok: false, error: `JSON invalide : ${(e as Error).message}` }
    }
    if (!body.content && !body.embeds) return { ok: false, error: 'message-vide' }
    const snippet = msg.raw?.trim() ? 'JSON' : msg.content || (msg.embed?.title ?? msg.embed?.description ?? '')
    return post(hook, body, snippet)
  })

  ipcMain.handle(WH.test, async (_e, hookId: string): Promise<{ ok: boolean; error?: string }> => {
    const hook = hooks.find((h) => h.id === hookId)
    if (!hook) return { ok: false, error: 'hook-introuvable' }
    return post(hook, { content: '✅ Test depuis Darling' }, '✅ Test depuis Darling')
  })

  ipcMain.handle(
    WH.deleteUrl,
    async (_e, url: string): Promise<{ ok: boolean; status?: number; error?: string }> => {
      const trimmed = String(url ?? '').trim()
      if (!WEBHOOK_RE.test(trimmed)) return { ok: false, error: 'url-invalide' }
      try {
        const res = await fetch(trimmed, { method: 'DELETE' })
        // 204 = deleted, 404 = already gone (treat as success).
        if (res.status === 204 || res.status === 404) return { ok: true, status: res.status }
        return { ok: false, status: res.status, error: `HTTP ${res.status}` }
      } catch (e) {
        return { ok: false, error: (e as Error).message }
      }
    }
  )

  ipcMain.handle(WH.clearLog, (): WhState => {
    log.length = 0
    return push()
  })

  return () => {
    ipcMain.removeHandler(WH.getState)
    ipcMain.removeHandler(WH.save)
    ipcMain.removeHandler(WH.remove)
    ipcMain.removeHandler(WH.send)
    ipcMain.removeHandler(WH.test)
    ipcMain.removeHandler(WH.deleteUrl)
    ipcMain.removeHandler(WH.clearLog)
  }
}
