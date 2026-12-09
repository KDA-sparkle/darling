import { app, BrowserWindow, ipcMain } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { ES, toDiscordPayload, type EmbedData, type EmbedTemplate } from '@shared/embed'

export function setupEmbed(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'embed')
  const storePath = join(dir, 'templates.json')

  const load = (): EmbedTemplate[] => {
    try {
      const raw = JSON.parse(readFileSync(storePath, 'utf8'))
      return Array.isArray(raw) ? (raw as EmbedTemplate[]) : []
    } catch {
      return []
    }
  }
  let templates = load()

  const persist = (): void => {
    try {
      mkdirSync(dir, { recursive: true })
      writeFileSync(storePath, JSON.stringify(templates, null, 2), 'utf8')
    } catch {
      /* best-effort */
    }
  }

  const emit = (): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(ES.event, templates)
  }

  ipcMain.handle(ES.getTemplates, () => templates)

  ipcMain.handle(ES.saveTemplate, (_e, name: string, data: EmbedData) => {
    const clean = (name ?? '').trim() || 'Template'
    // Overwrite a template with the same name, else add.
    const existing = templates.find((t) => t.name.toLowerCase() === clean.toLowerCase())
    if (existing) {
      existing.data = data
      existing.createdAt = Date.now()
    } else {
      templates.unshift({ id: randomUUID(), name: clean, data, createdAt: Date.now() })
    }
    persist()
    emit()
    return templates
  })

  ipcMain.handle(ES.deleteTemplate, (_e, id: string) => {
    templates = templates.filter((t) => t.id !== id)
    persist()
    emit()
    return templates
  })

  ipcMain.handle(ES.send, async (_e, webhookUrl: string, data: EmbedData) => {
    const url = (webhookUrl ?? '').trim()
    if (!/^https:\/\/(discord|discordapp)\.com\/api\/webhooks\//.test(url)) {
      return { ok: false, error: 'invalid-webhook' }
    }
    const payload = toDiscordPayload(data)
    if (!payload.content && !(payload.embeds[0] as Record<string, unknown>).description) {
      // Discord rejects a fully empty message; make sure there is something.
    }
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      if (r.ok) return { ok: true }
      const text = await r.text().catch(() => '')
      return { ok: false, error: `HTTP ${r.status} ${text.slice(0, 180)}` }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  return () => {
    ipcMain.removeHandler(ES.getTemplates)
    ipcMain.removeHandler(ES.saveTemplate)
    ipcMain.removeHandler(ES.deleteTemplate)
    ipcMain.removeHandler(ES.send)
  }
}
