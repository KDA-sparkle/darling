import { app, BrowserWindow, ipcMain } from 'electron'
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
import { documentFile, parseObject, reportProblem } from '../../vaultFile'
import { canSeal, hasClearUrl, openUrl, redactUrls, sealUrl, secretsSaved, type Secret } from '../../sealedUrl'

const flog = moduleLog('webhookstudio')
const MAX_LOG = 50

export function setupWebhookStudio(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'webhooks')
  const storePath = join(dir, 'store.json')

  let hooks: WhHook[] = []
  const log: WhLogEntry[] = []

  // The hooks are URLs that let anyone post: never replaced when unreadable.
  const disk = documentFile<{ hooks?: WhHook[] }>(storePath, {
    name: 'webhookstudio',
    parse: (text) => parseObject(text, (o) => o.hooks === undefined || Array.isArray(o.hooks)),
    empty: () => ({}),
    bakOf: (text) => (hasClearUrl(text, 'url') ? null : text),
    redact: redactUrls('url')
  })
  // On disk the URLs are encrypted (`urlEnc`), in memory they are clear.
  const secrets = new Map<string, Secret>()
  let clear = false
  let lost = false
  hooks = (disk.load().hooks ?? []).map((stored) => {
    const hook = { ...stored } as WhHook & Record<string, unknown>
    const secret = openUrl(hook, 'url')
    secrets.set(hook.id, secret)
    if (!secret.enc && secret.plain) clear = true
    if (secret.enc && secret.plain === undefined) lost = true
    return hook
  })

  const persist = (quiet?: boolean): boolean => {
    const stored = hooks.map((h) => {
      const hook = { ...h } as WhHook & Record<string, unknown>
      let secret = secrets.get(h.id)
      if (!secret) secrets.set(h.id, (secret = {}))
      sealUrl(hook, 'url', secret)
      return hook
    })
    if (!disk.save({ hooks: stored }, quiet)) return false
    if (!hooks.some((h) => secrets.get(h.id)?.enc && !h.url)) secretsSaved(storePath)
    return true
  }
  // URLs saved in clear by an older version are encrypted at launch.
  if (clear && canSeal()) persist(true)
  if (lost) reportProblem('webhookstudio', 'reenter', storePath)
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
    // encrypted on another PC: nothing to send to until it is typed again
    if (!hook.url) return { ok: false, error: 'url-a-ressaisir' }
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
    // no new URL while it cannot be encrypted
    if (!canSeal() && hooks.find((h) => h.id === id)?.url !== trimmed) {
      reportProblem('webhookstudio', 'noKey', storePath)
      return state()
    }
    if (id) {
      hooks = hooks.map((h) => (h.id === id ? { ...h, name: label, url: trimmed } : h))
    } else {
      hooks = [{ id: randomUUID(), name: label, url: trimmed, createdAt: Date.now() }, ...hooks]
    }
    if (persist() && canSeal()) secretsSaved(storePath, ['noKey'])
    flog.info(`webhook enregistré : ${label}`)
    return push()
  })

  ipcMain.handle(WH.remove, (_e, id: string): WhState => {
    hooks = hooks.filter((h) => h.id !== id)
    secrets.delete(id)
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
