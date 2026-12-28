import { app, BrowserWindow, ipcMain, safeStorage, shell } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import {
  SK,
  type SkSavedToken,
  type SkApplyResult,
  type SkAuthMode,
  type SkBlueprint,
  type SkChannel,
  type SkGuild,
  type SkIdentity,
  type SkNewChannel,
  type SkNewRole,
  type SkRolePatch,
  type SkChannelPatch,
  type SkOverwrite,
  type SkRole,
  type SkState,
  type SkStructure,
  type SkWebhook,
  type SkEmoji,
  type SkEmojiExport,
  type SkEmojiSlots,
  type SkGuildSecurity,
  type SkBan,
  type SkAuditEntry,
  type SkMember,
  type SkEvent,
  type SkNewEvent,
  type SkWelcome,
  type SkOnboarding,
  SK_CH
} from '@shared/serverkit'
import { moduleLog } from '../../logging'
import { documentFile, isEntry, parseArray, parseList } from '../../vaultFile'
import { isUnreadable, sealedList } from '../../sealedUrl'

const API = 'https://discord.com/api/v10'
const ADMIN = 1n << 3n
const MANAGE_GUILD = 1n << 5n

// Discord wants a role color as an integer. Accept a number, a "#8B1538" / "8B1538"
// hex string, or a decimal string, so hand-written blueprints "just work".
function toColorInt(c: unknown): number {
  if (typeof c === 'number' && Number.isFinite(c)) return Math.max(0, Math.min(0xffffff, Math.round(c)))
  if (typeof c === 'string') {
    const h = c.trim().replace(/^#/, '')
    if (/^[0-9a-fA-F]{6}$/.test(h)) return parseInt(h, 16)
    const n = Number(c.trim())
    if (Number.isFinite(n)) return Math.max(0, Math.min(0xffffff, Math.round(n)))
  }
  return 0
}

export function setupServerStudio(getWindow: () => BrowserWindow | null): () => void {
  let mode: SkAuthMode = 'bot'
  let token = '' // in-memory only, never persisted to disk
  let identity: SkIdentity | null = null
  let guilds: SkGuild[] = []
  let guildId: string | null = null
  let structure: SkStructure | null = null
  let busy = false
  let applying = false
  let log: string[] = []

  // ---- saved tokens (OS-encrypted on disk) --------------------------------
  interface SavedRec {
    id: string
    label: string
    mode: SkAuthMode
    name: string | null
    enc: string // base64 of safeStorage.encryptString(token)
  }
  const skDir = join(app.getPath('userData'), 'serverstudio')
  const tokensFile = join(skDir, 'tokens.json')
  let savedRecs: SavedRec[] = []
  const disk = documentFile<SavedRec[]>(tokensFile, {
    name: 'serverstudio',
    parse: (text) => parseList<SavedRec>(text),
    empty: () => [],
    salvage: (text) => (parseArray(text) ?? []).filter(isEntry) as SavedRec[],
    serialize: (recs) => JSON.stringify(recs)
  })
  const watchSecrets = sealedList('serverstudio', tokensFile)
  const loadSaved = (): void => {
    savedRecs = disk.load()
    watchSecrets(savedRecs.map((r) => r.enc))
  }
  const persistSaved = (): void => {
    if (disk.save(savedRecs)) watchSecrets(savedRecs.map((r) => r.enc))
  }
  const decryptRec = (r: SavedRec): string | null => {
    try {
      if (!safeStorage.isEncryptionAvailable()) return null
      return safeStorage.decryptString(Buffer.from(r.enc, 'base64'))
    } catch {
      return null
    }
  }

  const flog = moduleLog('serverstudio')
  const pushLog = (s: string): void => {
    log.push(`${new Date().toLocaleTimeString()} · ${s}`)
    if (log.length > 200) log = log.slice(-150)
    flog.write('info', s)
  }

  const state = (): SkState => ({
    mode,
    connected: !!identity,
    identity,
    guilds,
    guildId,
    structure,
    busy,
    log: log.slice(-120),
    saved: savedRecs.map((r): SkSavedToken => ({ id: r.id, label: r.label, mode: r.mode, name: r.name, unreadable: isUnreadable(r.enc) }))
  })

  const emit = (): void => {
    getWindow()?.webContents.send(SK.event, state())
  }

  // ----------------------------------------------------------- Discord REST
  const authHeader = (): string => (mode === 'bot' ? `Bot ${token}` : token)

  interface Resp {
    status: number
    json: unknown
  }
  const req = async (
    path: string,
    init?: { method?: string; body?: unknown; reason?: string }
  ): Promise<Resp> => {
    const doFetch = async (): Promise<Response> =>
      fetch(`${API}${path}`, {
        method: init?.method ?? 'GET',
        headers: {
          Authorization: authHeader(),
          'Content-Type': 'application/json',
          'X-Discord-Locale': 'fr',
          ...(init?.reason ? { 'X-Audit-Log-Reason': encodeURIComponent(init.reason) } : {})
        },
        body: init?.body !== undefined ? JSON.stringify(init.body) : undefined
      })
    let res = await doFetch()
    // basic rate-limit courtesy: wait out one 429 then retry
    if (res.status === 429) {
      let retry = 1
      try {
        const body = (await res.clone().json()) as { retry_after?: number } | null
        retry = Number(body?.retry_after) || 1
      } catch {
        /* default */
      }
      pushLog(`rate-limit, pause ${retry}s…`)
      emit()
      await new Promise((r) => setTimeout(r, Math.min(retry, 10) * 1000 + 250))
      res = await doFetch()
    }
    let json: unknown = null
    try {
      json = await res.json()
    } catch {
      json = null
    }
    return { status: res.status, json }
  }

  const errMsg = (r: Resp): string => {
    const j = r.json as { message?: string; code?: number } | null
    return j?.message ? `${j.message}${j.code ? ` (${j.code})` : ''}` : `HTTP ${r.status}`
  }

  // --------------------------------------------------------------- connect
  const connect = async (m: SkAuthMode, t: string): Promise<{ ok: boolean; error?: string }> => {
    mode = m
    token = t.trim()
    identity = null
    guilds = []
    guildId = null
    structure = null
    if (!token) return { ok: false, error: 'Token vide' }
    const me = await req('/users/@me')
    if (me.status !== 200) {
      const e = errMsg(me)
      pushLog(`connexion échouée : ${e}`)
      emit()
      return { ok: false, error: e }
    }
    const u = me.json as {
      id: string
      username: string
      global_name?: string | null
      avatar: string | null
      bot?: boolean
    }
    identity = {
      id: u.id,
      name: u.global_name || u.username,
      avatar: u.avatar,
      bot: !!u.bot
    }
    pushLog(`connecté : ${identity.name} (${mode === 'bot' ? 'bot' : 'selfbot'})`)
    await loadGuilds()
    emit()
    return { ok: true }
  }

  const loadGuilds = async (): Promise<void> => {
    const r = await req('/users/@me/guilds')
    if (r.status !== 200) {
      pushLog(`serveurs : ${errMsg(r)}`)
      guilds = []
      return
    }
    const arr = (r.json as Array<{
      id: string
      name: string
      icon: string | null
      owner?: boolean
      permissions?: string
    }>) ?? []
    guilds = arr.map((g) => {
      let perms = 0n
      try {
        perms = BigInt(g.permissions || '0')
      } catch {
        perms = 0n
      }
      const canManage =
        !!g.owner || (perms & ADMIN) === ADMIN || (perms & MANAGE_GUILD) === MANAGE_GUILD
      return { id: g.id, name: g.name, icon: g.icon, owner: !!g.owner, canManage }
    })
    pushLog(`${guilds.length} serveur(s) chargé(s)`)
  }

  // -------------------------------------------------------------- structure
  const loadStructure = async (): Promise<{ ok: boolean; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur sélectionné' }
    busy = true
    emit()
    try {
      const [rolesR, chR] = await Promise.all([
        req(`/guilds/${guildId}/roles`),
        req(`/guilds/${guildId}/channels`)
      ])
      if (rolesR.status !== 200) return { ok: false, error: errMsg(rolesR) }
      if (chR.status !== 200) return { ok: false, error: errMsg(chR) }
      const roles = (rolesR.json as Array<Record<string, unknown>>).map(
        (r): SkRole => ({
          id: String(r.id),
          name: String(r.name),
          color: Number(r.color ?? 0),
          position: Number(r.position ?? 0),
          permissions: String(r.permissions ?? '0'),
          hoist: !!r.hoist,
          mentionable: !!r.mentionable,
          managed: !!r.managed
        })
      )
      const channels = (chR.json as Array<Record<string, unknown>>).map(
        (c): SkChannel => ({
          id: String(c.id),
          type: Number(c.type ?? 0),
          name: String(c.name ?? ''),
          parentId: c.parent_id ? String(c.parent_id) : null,
          position: Number(c.position ?? 0),
          topic: (c.topic as string) ?? null,
          overwrites: Array.isArray(c.permission_overwrites)
            ? (c.permission_overwrites as Record<string, unknown>[]).map((o) => ({
                targetId: String(o.id),
                type: Number(o.type ?? 0),
                allow: String(o.allow ?? '0'),
                deny: String(o.deny ?? '0')
              }))
            : []
        })
      )
      roles.sort((a, b) => b.position - a.position)
      channels.sort((a, b) => a.position - b.position)
      structure = { roles, channels }
      pushLog(`structure : ${roles.length} rôles, ${channels.length} salons`)
      return { ok: true }
    } finally {
      busy = applying // still busy when called from applyBlueprint
      emit()
    }
  }

  // --------------------------------------------------------------- mutations
  const createRole = async (role: SkNewRole): Promise<{ ok: boolean; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur' }
    const r = await req(`/guilds/${guildId}/roles`, {
      method: 'POST',
      body: {
        name: role.name,
        color: role.color,
        hoist: role.hoist,
        mentionable: role.mentionable,
        permissions: role.permissions
      }
    })
    if (r.status >= 200 && r.status < 300) {
      pushLog(`rôle créé : ${role.name}`)
      await loadStructure()
      return { ok: true }
    }
    const e = errMsg(r)
    pushLog(`rôle échoué : ${e}`)
    emit()
    return { ok: false, error: e }
  }

  const deleteRole = async (roleId: string): Promise<{ ok: boolean; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur' }
    const r = await req(`/guilds/${guildId}/roles/${roleId}`, { method: 'DELETE' })
    if (r.status >= 200 && r.status < 300) {
      pushLog('rôle supprimé')
      await loadStructure()
      return { ok: true }
    }
    const e = errMsg(r)
    pushLog(`suppression rôle échouée : ${e}`)
    emit()
    return { ok: false, error: e }
  }

  const createChannel = async (ch: SkNewChannel): Promise<{ ok: boolean; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur' }
    const r = await req(`/guilds/${guildId}/channels`, {
      method: 'POST',
      body: {
        name: ch.name,
        type: ch.type,
        parent_id: ch.parentId ?? undefined,
        topic: ch.topic || undefined
      }
    })
    if (r.status >= 200 && r.status < 300) {
      pushLog(`salon créé : ${ch.name}`)
      await loadStructure()
      return { ok: true }
    }
    const e = errMsg(r)
    pushLog(`salon échoué : ${e}`)
    emit()
    return { ok: false, error: e }
  }

  const editRole = async (
    roleId: string,
    patch: SkRolePatch
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur' }
    const body: Record<string, unknown> = {}
    if (patch.name !== undefined) body.name = patch.name
    if (patch.color !== undefined) body.color = toColorInt(patch.color)
    if (patch.hoist !== undefined) body.hoist = !!patch.hoist
    if (patch.mentionable !== undefined) body.mentionable = !!patch.mentionable
    if (patch.permissions !== undefined) body.permissions = String(patch.permissions)
    const r = await req(`/guilds/${guildId}/roles/${roleId}`, { method: 'PATCH', body })
    if (r.status >= 200 && r.status < 300) {
      pushLog(`rôle modifié : ${patch.name ?? roleId}`)
      await loadStructure()
      return { ok: true }
    }
    const e = errMsg(r)
    pushLog(`édition rôle échouée : ${e}`)
    emit()
    return { ok: false, error: e }
  }

  const editChannel = async (
    channelId: string,
    patch: SkChannelPatch
  ): Promise<{ ok: boolean; error?: string }> => {
    const body: Record<string, unknown> = {}
    if (patch.name !== undefined) body.name = patch.name
    if (patch.topic !== undefined) body.topic = patch.topic
    const r = await req(`/channels/${channelId}`, { method: 'PATCH', body })
    if (r.status >= 200 && r.status < 300) {
      pushLog(`salon modifié : ${patch.name ?? channelId}`)
      await loadStructure()
      return { ok: true }
    }
    const e = errMsg(r)
    pushLog(`édition salon échouée : ${e}`)
    emit()
    return { ok: false, error: e }
  }

  const setMemberNick = async (
    userId: string,
    nick: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur' }
    const r = await req(`/guilds/${guildId}/members/${userId}`, {
      method: 'PATCH',
      body: { nick: nick || null }
    })
    if (r.status >= 200 && r.status < 300) {
      pushLog(`pseudo modifié : ${nick || '(réinitialisé)'}`)
      return { ok: true }
    }
    const e = errMsg(r)
    pushLog(`pseudo échoué : ${e}`)
    return { ok: false, error: e }
  }

  const setMemberRole = async (
    userId: string,
    roleId: string,
    add: boolean
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur' }
    const r = await req(`/guilds/${guildId}/members/${userId}/roles/${roleId}`, {
      method: add ? 'PUT' : 'DELETE'
    })
    if (r.status >= 200 && r.status < 300) {
      pushLog(add ? 'rôle ajouté au membre' : 'rôle retiré du membre')
      return { ok: true }
    }
    const e = errMsg(r)
    pushLog(`rôle membre échoué : ${e}`)
    return { ok: false, error: e }
  }

  const deleteChannel = async (channelId: string): Promise<{ ok: boolean; error?: string }> => {
    const r = await req(`/channels/${channelId}`, { method: 'DELETE' })
    if (r.status >= 200 && r.status < 300) {
      pushLog('salon supprimé')
      await loadStructure()
      return { ok: true }
    }
    const e = errMsg(r)
    pushLog(`suppression salon échouée : ${e}`)
    emit()
    return { ok: false, error: e }
  }

  const setOverwrite = async (ow: SkOverwrite): Promise<{ ok: boolean; error?: string }> => {
    const r = await req(`/channels/${ow.channelId}/permissions/${ow.targetId}`, {
      method: 'PUT',
      body: { type: 0, allow: ow.allow, deny: ow.deny }
    })
    if (r.status >= 200 && r.status < 300) {
      pushLog('permissions mises à jour')
      emit()
      return { ok: true }
    }
    const e = errMsg(r)
    pushLog(`permissions échouées : ${e}`)
    emit()
    return { ok: false, error: e }
  }

  // --------------------------------------------------------------- blueprint
  const exportBlueprint = (): SkBlueprint | null => {
    if (!structure) return null
    const catName = new Map(
      structure.channels.filter((c) => c.type === SK_CH.category).map((c) => [c.id, c.name])
    )
    // Map role id -> name, so channel overwrites can be stored by name (portable).
    const roleName = new Map(structure.roles.map((r) => [r.id, r.name]))
    const g = guilds.find((x) => x.id === guildId)
    return {
      version: 1,
      name: g?.name || 'serveur',
      roles: structure.roles
        .filter((r) => !r.managed && r.name !== '@everyone')
        .map((r) => ({
          id: r.id,
          name: r.name,
          color: r.color,
          hoist: r.hoist,
          mentionable: r.mentionable,
          permissions: r.permissions
        })),
      channels: structure.channels.map((c) => {
        // Keep only role overwrites (type 0) that resolve to a known role name.
        const ows = (c.overwrites ?? [])
          .filter((o) => o.type === 0 && roleName.has(o.targetId))
          .map((o) => ({ role: roleName.get(o.targetId) as string, roleId: o.targetId, allow: o.allow, deny: o.deny }))
          .filter((o) => o.allow !== '0' || o.deny !== '0')
        return {
          id: c.id,
          type: c.type,
          name: c.name,
          parent: c.parentId ? catName.get(c.parentId) ?? null : null,
          topic: c.topic || undefined,
          ...(ows.length ? { overwrites: ows } : {})
        }
      })
    }
  }

  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

  const applyBlueprint = async (bp: SkBlueprint): Promise<SkApplyResult> => {
    const result: SkApplyResult = {
      ok: false,
      created: { roles: 0, categories: 0, channels: 0, overwrites: 0 },
      errors: []
    }
    if (!guildId) {
      result.errors.push('Aucun serveur sélectionné')
      return result
    }
    if (applying) {
      result.errors.push('Un blueprint est déjà en cours d’application')
      return result
    }
    applying = true
    busy = true
    emit()
    try {
      await loadStructure()
      const lower = (s: string): string => s.trim().toLowerCase()
      const roleNames = new Set((structure?.roles ?? []).map((r) => lower(r.name)))
      // roles
      for (const r of bp.roles ?? []) {
        if (roleNames.has(lower(r.name))) continue
        const res = await req(`/guilds/${guildId}/roles`, {
          method: 'POST',
          body: {
            name: r.name,
            color: toColorInt(r.color),
            hoist: !!r.hoist,
            mentionable: !!r.mentionable,
            ...(r.permissions ? { permissions: String(r.permissions) } : {})
          }
        })
        if (res.status >= 200 && res.status < 300) {
          result.created.roles++
          pushLog(`rôle créé : ${r.name}`)
        } else result.errors.push(`rôle ${r.name}: ${errMsg(res)}`)
        emit()
        await sleep(400)
      }
      // categories first, so channels can be parented
      const catId = new Map<string, string>() // lower(name) -> id
      for (const c of structure?.channels ?? []) {
        if (c.type === SK_CH.category) catId.set(lower(c.name), c.id)
      }
      const existingCh = new Set(
        (structure?.channels ?? []).map((c) => `${c.type}:${lower(c.name)}:${c.parentId ?? ''}`)
      )
      for (const c of (bp.channels ?? []).filter((c) => c.type === SK_CH.category)) {
        if (catId.has(lower(c.name))) continue
        const res = await req(`/guilds/${guildId}/channels`, {
          method: 'POST',
          body: { name: c.name, type: SK_CH.category }
        })
        if (res.status >= 200 && res.status < 300) {
          result.created.categories++
          const j = res.json as { id?: string }
          if (j?.id) catId.set(lower(c.name), j.id)
          pushLog(`catégorie créée : ${c.name}`)
        } else result.errors.push(`catégorie ${c.name}: ${errMsg(res)}`)
        emit()
        await sleep(400)
      }
      // then the rest of the channels
      for (const c of (bp.channels ?? []).filter((c) => c.type !== SK_CH.category)) {
        const parentId = c.parent ? catId.get(lower(c.parent)) ?? null : null
        const key = `${c.type}:${lower(c.name)}:${parentId ?? ''}`
        if (existingCh.has(key)) continue
        const res = await req(`/guilds/${guildId}/channels`, {
          method: 'POST',
          body: { name: c.name, type: c.type, parent_id: parentId ?? undefined, topic: c.topic || undefined }
        })
        if (res.status >= 200 && res.status < 300) {
          result.created.channels++
          pushLog(`salon créé : ${c.name}`)
        } else result.errors.push(`salon ${c.name}: ${errMsg(res)}`)
        emit()
        await sleep(400)
      }

      // permission overwrites: applied to both new and existing channels, by role
      // name. Needs up-to-date ids, so reload first.
      await loadStructure()
      const roleIdByName = new Map<string, string>()
      const roleIdSet = new Set<string>()
      for (const r of structure?.roles ?? []) {
        roleIdByName.set(lower(r.name), r.id)
        roleIdSet.add(r.id)
      }
      const catIdNow = new Map<string, string>()
      const chanIdByKey = new Map<string, string>()
      const chanIdSet = new Set<string>()
      for (const c of structure?.channels ?? []) {
        if (c.type === SK_CH.category) catIdNow.set(lower(c.name), c.id)
        chanIdByKey.set(`${c.type}:${lower(c.name)}:${c.parentId ?? ''}`, c.id)
        chanIdSet.add(c.id)
      }
      for (const c of bp.channels ?? []) {
        if (!c.overwrites || c.overwrites.length === 0) continue
        const parentId =
          c.type === SK_CH.category ? null : c.parent ? catIdNow.get(lower(c.parent)) ?? null : null
        // Prefer the exact id captured on export; fall back to name+parent matching.
        const channelId =
          c.id && chanIdSet.has(c.id)
            ? c.id
            : c.type === SK_CH.category
              ? catIdNow.get(lower(c.name))
              : chanIdByKey.get(`${c.type}:${lower(c.name)}:${parentId ?? ''}`)
        if (!channelId) {
          result.errors.push(`perms ${c.name}: salon introuvable`)
          continue
        }
        for (const o of c.overwrites) {
          const roleId = o.roleId && roleIdSet.has(o.roleId) ? o.roleId : roleIdByName.get(lower(o.role))
          if (!roleId) {
            result.errors.push(`perms ${c.name}/${o.role}: rôle introuvable`)
            continue
          }
          const res = await req(`/channels/${channelId}/permissions/${roleId}`, {
            method: 'PUT',
            body: { type: 0, allow: String(o.allow || '0'), deny: String(o.deny || '0') }
          })
          if (res.status >= 200 && res.status < 300) {
            result.created.overwrites++
            pushLog(`perms : ${c.name} / ${o.role}`)
          } else result.errors.push(`perms ${c.name}/${o.role}: ${errMsg(res)}`)
          emit()
          await sleep(300)
        }
      }

      result.ok = result.errors.length === 0
      pushLog(
        `blueprint appliqué : ${result.created.roles} rôles, ${result.created.categories} catégories, ${result.created.channels} salons, ${result.created.overwrites} perms` +
          (result.errors.length ? `, ${result.errors.length} erreur(s)` : '')
      )
      await loadStructure()
      return result
    } finally {
      applying = false
      busy = false
      emit()
    }
  }

  // --------------------------------------------------------------- webhooks
  const listWebhooks = async (): Promise<SkWebhook[]> => {
    if (!guildId) return []
    const r = await req(`/guilds/${guildId}/webhooks`)
    if (r.status !== 200) {
      pushLog(`webhooks : ${errMsg(r)}`)
      emit()
      return []
    }
    return (r.json as Array<Record<string, unknown>>).map((w) => ({
      id: String(w.id),
      name: String(w.name ?? 'webhook'),
      channelId: String(w.channel_id ?? ''),
      avatar: (w.avatar as string) ?? null,
      url: w.token ? `https://discord.com/api/webhooks/${w.id}/${w.token}` : null
    }))
  }
  const createWebhook = async (channelId: string, name: string): Promise<{ ok: boolean; error?: string }> => {
    const r = await req(`/channels/${channelId}/webhooks`, { method: 'POST', body: { name } })
    if (r.status >= 200 && r.status < 300) {
      pushLog(`webhook créé : ${name}`)
      emit()
      return { ok: true }
    }
    const e = errMsg(r)
    pushLog(`webhook échoué : ${e}`)
    emit()
    return { ok: false, error: e }
  }
  const deleteWebhook = async (webhookId: string): Promise<{ ok: boolean; error?: string }> => {
    const r = await req(`/webhooks/${webhookId}`, { method: 'DELETE' })
    if (r.status >= 200 && r.status < 300) {
      pushLog('webhook supprimé')
      emit()
      return { ok: true }
    }
    const e = errMsg(r)
    emit()
    return { ok: false, error: e }
  }
  const sendWebhook = async (
    url: string,
    content: string,
    username?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!/^https:\/\/(discord|discordapp)\.com\/api\/webhooks\//.test(url)) {
      return { ok: false, error: 'URL de webhook invalide' }
    }
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, username: username || undefined })
      })
      if (res.status >= 200 && res.status < 300) {
        pushLog('message webhook envoyé')
        emit()
        return { ok: true }
      }
      return { ok: false, error: `HTTP ${res.status}` }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  }

  // ----------------------------------------------------------------- emojis
  const fetchEmojis = async (gid: string): Promise<SkEmoji[]> => {
    const r = await req(`/guilds/${gid}/emojis`)
    if (r.status !== 200) {
      pushLog(`emojis : ${errMsg(r)}`)
      emit()
      return []
    }
    return (r.json as Array<Record<string, unknown>>).map((e) => ({
      id: String(e.id),
      name: String(e.name ?? ''),
      animated: !!e.animated,
      url: `https://cdn.discordapp.com/emojis/${e.id}.${e.animated ? 'gif' : 'png'}?size=64`
    }))
  }
  const listEmojis = async (): Promise<SkEmoji[]> => (guildId ? fetchEmojis(guildId) : [])
  const listGuildEmojis = async (gid: string): Promise<SkEmoji[]> =>
    /^\d{5,25}$/.test(String(gid)) ? fetchEmojis(String(gid)) : []
  const createEmoji = async (name: string, image: string): Promise<{ ok: boolean; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur' }
    const r = await req(`/guilds/${guildId}/emojis`, { method: 'POST', body: { name, image } })
    if (r.status >= 200 && r.status < 300) {
      pushLog(`emoji ajouté : ${name}`)
      emit()
      return { ok: true }
    }
    const e = errMsg(r)
    pushLog(`emoji échoué : ${e}`)
    emit()
    return { ok: false, error: e }
  }
  const deleteEmoji = async (emojiId: string): Promise<{ ok: boolean; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur' }
    const r = await req(`/guilds/${guildId}/emojis/${emojiId}`, { method: 'DELETE' })
    if (r.status >= 200 && r.status < 300) {
      pushLog('emoji supprimé')
      emit()
      return { ok: true }
    }
    const e = errMsg(r)
    emit()
    return { ok: false, error: e }
  }
  const cleanEmojiName = (n: string): string => String(n ?? '').replace(/[^\w]/g, '_').slice(0, 32)
  const renameEmoji = async (emojiId: string, name: string): Promise<{ ok: boolean; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur' }
    const clean = cleanEmojiName(name)
    if (clean.length < 2) return { ok: false, error: 'Nom trop court (2 caractères min.)' }
    const r = await req(`/guilds/${guildId}/emojis/${emojiId}`, { method: 'PATCH', body: { name: clean } })
    if (r.status >= 200 && r.status < 300) {
      pushLog(`emoji renommé : ${clean}`)
      emit()
      return { ok: true }
    }
    const e = errMsg(r)
    emit()
    return { ok: false, error: e }
  }
  const emojiSlots = async (): Promise<SkEmojiSlots | null> => {
    if (!guildId) return null
    const r = await req(`/guilds/${guildId}`)
    if (r.status !== 200) return null
    const g = r.json as { premium_tier?: number; premium_subscription_count?: number; features?: string[] }
    const tier = Math.max(0, Math.min(3, Number(g.premium_tier) || 0))
    let limit = [50, 100, 150, 250][tier]
    if (Array.isArray(g.features) && g.features.includes('MORE_EMOJI')) limit = Math.max(limit, 200)
    return { tier, limit, boosts: Number(g.premium_subscription_count) || 0 }
  }
  /** Fetch a Discord CDN emoji image; returns null when it is missing or above `maxBytes`. */
  const fetchEmojiImage = async (id: string, animated: boolean, size?: number): Promise<Buffer | null> => {
    const url = `https://cdn.discordapp.com/emojis/${id}.${animated ? 'gif' : 'png'}${size ? `?size=${size}` : ''}`
    try {
      const res = await fetch(url)
      if (!res.ok) return null
      return Buffer.from(await res.arrayBuffer())
    } catch {
      return null
    }
  }
  const exportEmojis = async (): Promise<SkEmojiExport> => {
    if (!guildId) return { ok: false, count: 0, error: 'Aucun serveur' }
    const list = await listEmojis()
    if (list.length === 0) return { ok: false, count: 0, error: 'Aucun emoji à exporter' }
    const gName = guilds.find((g) => g.id === guildId)?.name ?? guildId
    const safe = gName.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 60) || guildId
    const dir = join(app.getPath('downloads'), 'Darling Dumps', 'emojis', safe)
    try {
      mkdirSync(dir, { recursive: true })
    } catch (err) {
      return { ok: false, count: 0, error: String(err) }
    }
    let count = 0
    for (const em of list) {
      const buf = await fetchEmojiImage(em.id, em.animated)
      if (!buf) continue
      try {
        writeFileSync(join(dir, `${em.name}_${em.id}.${em.animated ? 'gif' : 'png'}`), buf)
        count++
      } catch {
        /* skip this one */
      }
    }
    pushLog(`emojis exportés : ${count}/${list.length}`)
    emit()
    void shell.openPath(dir)
    return { ok: count > 0, count, dir }
  }
  const copyEmoji = async (
    sourceId: string,
    animated: boolean,
    name: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur' }
    if (!/^\d{5,25}$/.test(String(sourceId))) return { ok: false, error: 'Emoji invalide' }
    const clean = cleanEmojiName(name)
    if (clean.length < 2) return { ok: false, error: 'Nom trop court (2 caractères min.)' }
    // Discord caps emoji uploads at 256 KB: try the original, then smaller renders.
    let buf: Buffer | null = null
    for (const size of [undefined, 128, 96, 64]) {
      const b = await fetchEmojiImage(String(sourceId), !!animated, size)
      if (b && b.length <= 256 * 1024) {
        buf = b
        break
      }
    }
    if (!buf) return { ok: false, error: 'Image introuvable ou trop lourde' }
    const uri = `data:image/${animated ? 'gif' : 'png'};base64,${buf.toString('base64')}`
    return createEmoji(clean, uri)
  }

  // ------------------------------------------------------------------ audit
  const guildSecurity = async (): Promise<SkGuildSecurity | null> => {
    if (!guildId) return null
    const r = await req(`/guilds/${guildId}?with_counts=true`)
    if (r.status !== 200) return null
    const g = r.json as Record<string, unknown>
    return {
      verificationLevel: Number(g.verification_level) || 0,
      mfaLevel: Number(g.mfa_level) || 0,
      explicitContentFilter: Number(g.explicit_content_filter) || 0,
      defaultNotifications: Number(g.default_message_notifications) || 0,
      memberCount: Number(g.approximate_member_count) || 0,
      community: Array.isArray(g.features) && (g.features as string[]).includes('COMMUNITY')
    }
  }
  const saveAuditReport = async (markdown: string): Promise<{ ok: boolean; path?: string; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur' }
    const text = String(markdown ?? '').slice(0, 2_000_000)
    const gName = guilds.find((g) => g.id === guildId)?.name ?? guildId
    const safe = gName.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 60) || guildId
    const dir = join(app.getPath('downloads'), 'Darling Dumps', 'audit')
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
    const path = join(dir, `${safe}_${stamp}.md`)
    try {
      mkdirSync(dir, { recursive: true })
      writeFileSync(path, text, 'utf8')
    } catch (err) {
      return { ok: false, error: String(err) }
    }
    pushLog('rapport d’audit enregistré')
    emit()
    shell.showItemInFolder(path)
    return { ok: true, path }
  }

  // ---------------------------------------------------------------- members
  const mapMember = (m: Record<string, unknown>): SkMember => {
    const u = (m.user ?? {}) as Record<string, unknown>
    return {
      id: String(u.id ?? ''),
      username: String((u.global_name as string) || u.username || '?'),
      nick: (m.nick as string) ?? null,
      avatar: u.avatar
        ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=32`
        : null,
      roles: Array.isArray(m.roles) ? (m.roles as string[]) : [],
      joinedAt: (m.joined_at as string) ?? null,
      bot: !!u.bot,
      timeoutUntil: (m.communication_disabled_until as string) ?? null
    }
  }
  const listMembers = async (query: string): Promise<SkMember[]> => {
    if (!guildId) return []
    const q = query.trim()
    const path = q
      ? `/guilds/${guildId}/members/search?query=${encodeURIComponent(q)}&limit=50`
      : `/guilds/${guildId}/members?limit=100`
    const r = await req(path)
    if (r.status !== 200) {
      pushLog(`membres : ${errMsg(r)} (le bot a-t-il l'intent GUILD_MEMBERS ?)`)
      emit()
      return []
    }
    return (r.json as Array<Record<string, unknown>>).map(mapMember)
  }
  const kickMember = async (userId: string, reason?: string): Promise<{ ok: boolean; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur' }
    const r = await req(`/guilds/${guildId}/members/${userId}`, { method: 'DELETE', reason })
    if (r.status >= 200 && r.status < 300) {
      pushLog(`membre expulsé : ${userId}`)
      emit()
      return { ok: true }
    }
    const e = errMsg(r)
    emit()
    return { ok: false, error: e }
  }
  const banMember = async (
    userId: string,
    deleteDays: number,
    reason?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur' }
    const r = await req(`/guilds/${guildId}/bans/${userId}`, {
      method: 'PUT',
      body: { delete_message_seconds: Math.max(0, Math.min(7, deleteDays)) * 86400 },
      reason
    })
    if (r.status >= 200 && r.status < 300) {
      pushLog(`membre banni : ${userId}`)
      emit()
      return { ok: true }
    }
    const e = errMsg(r)
    emit()
    return { ok: false, error: e }
  }
  const timeoutMember = async (
    userId: string,
    minutes: number,
    reason?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur' }
    const until =
      minutes > 0 ? new Date(Date.now() + minutes * 60_000).toISOString() : null
    const r = await req(`/guilds/${guildId}/members/${userId}`, {
      method: 'PATCH',
      body: { communication_disabled_until: until },
      reason
    })
    if (r.status >= 200 && r.status < 300) {
      pushLog(minutes > 0 ? `timeout ${minutes}min : ${userId}` : `timeout retiré : ${userId}`)
      emit()
      return { ok: true }
    }
    const e = errMsg(r)
    emit()
    return { ok: false, error: e }
  }
  const userName = (u: Record<string, unknown> | undefined): string =>
    String((u?.global_name as string) || u?.username || '?')
  const listBans = async (): Promise<{ ok: boolean; bans: SkBan[]; error?: string }> => {
    if (!guildId) return { ok: false, bans: [], error: 'Aucun serveur' }
    const r = await req(`/guilds/${guildId}/bans?limit=1000`)
    if (r.status !== 200) return { ok: false, bans: [], error: errMsg(r) }
    const bans = (r.json as Array<Record<string, unknown>>).map((b) => {
      const u = (b.user ?? {}) as Record<string, unknown>
      return {
        id: String(u.id ?? ''),
        username: userName(u),
        avatar: u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=32` : null,
        reason: (b.reason as string) ?? null
      }
    })
    return { ok: true, bans }
  }
  const unbanMember = async (userId: string, reason?: string): Promise<{ ok: boolean; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur' }
    if (!/^\d{5,25}$/.test(String(userId))) return { ok: false, error: 'ID invalide' }
    const r = await req(`/guilds/${guildId}/bans/${userId}`, { method: 'DELETE', reason })
    if (r.status >= 200 && r.status < 300) {
      pushLog(`ban levé : ${userId}`)
      emit()
      return { ok: true }
    }
    const e = errMsg(r)
    emit()
    return { ok: false, error: e }
  }
  const auditValue = (v: unknown): string | null => {
    if (v === undefined || v === null) return null
    if (Array.isArray(v))
      return v
        .map((x) => (x && typeof x === 'object' ? String((x as { name?: string }).name ?? (x as { id?: string }).id ?? '') : String(x)))
        .join(', ')
        .slice(0, 200)
    if (typeof v === 'object') return JSON.stringify(v).slice(0, 200)
    return String(v).slice(0, 200)
  }
  const listAuditLog = async (
    actionType: number,
    before?: string
  ): Promise<{ ok: boolean; entries: SkAuditEntry[]; error?: string }> => {
    if (!guildId) return { ok: false, entries: [], error: 'Aucun serveur' }
    const qs = new URLSearchParams({ limit: '50' })
    const t = Math.floor(Number(actionType) || 0)
    if (t > 0) qs.set('action_type', String(t))
    if (before && /^\d{5,25}$/.test(before)) qs.set('before', before)
    const r = await req(`/guilds/${guildId}/audit-logs?${qs.toString()}`)
    if (r.status !== 200) return { ok: false, entries: [], error: errMsg(r) }
    const j = (r.json ?? {}) as Record<string, unknown>
    const users = new Map<string, string>()
    for (const u of (j.users as Array<Record<string, unknown>>) ?? []) users.set(String(u.id), userName(u))
    for (const w of (j.webhooks as Array<Record<string, unknown>>) ?? []) users.set(String(w.id), String(w.name ?? 'webhook'))
    for (const i of (j.integrations as Array<Record<string, unknown>>) ?? []) users.set(String(i.id), String(i.name ?? 'intégration'))
    const entries = ((j.audit_log_entries as Array<Record<string, unknown>>) ?? []).map((e) => {
      const id = String(e.id)
      let createdAt = 0
      try {
        createdAt = Number((BigInt(id) >> 22n) + 1420070400000n)
      } catch {
        createdAt = 0
      }
      const actorId = (e.user_id as string) ?? null
      const targetId = (e.target_id as string) ?? null
      return {
        id,
        actionType: Number(e.action_type) || 0,
        actorId,
        actorName: actorId ? (users.get(actorId) ?? null) : null,
        targetId,
        targetName: targetId ? (users.get(targetId) ?? null) : null,
        reason: (e.reason as string) ?? null,
        createdAt,
        changes: ((e.changes as Array<Record<string, unknown>>) ?? []).slice(0, 12).map((c) => ({
          key: String(c.key ?? ''),
          old: auditValue(c.old_value),
          new: auditValue(c.new_value)
        }))
      }
    })
    return { ok: true, entries }
  }

  const mapEvent = (e: Record<string, unknown>): SkEvent => ({
    id: String(e.id),
    name: String(e.name ?? ''),
    description: (e.description as string) ?? null,
    startTime: String(e.scheduled_start_time ?? ''),
    endTime: (e.scheduled_end_time as string) ?? null,
    status: Number(e.status ?? 1),
    entityType: Number(e.entity_type ?? 3),
    location:
      ((e.entity_metadata as { location?: string } | null)?.location as string) ?? null,
    channelId: (e.channel_id as string) ?? null,
    userCount: Number(e.user_count ?? 0)
  })
  const listEvents = async (): Promise<SkEvent[]> => {
    if (!guildId) return []
    const r = await req(`/guilds/${guildId}/scheduled-events?with_user_count=true`)
    if (r.status < 200 || r.status >= 300) {
      pushLog(`événements indisponibles (${r.status})`)
      return []
    }
    const arr = r.json as Record<string, unknown>[]
    return Array.isArray(arr) ? arr.map(mapEvent) : []
  }
  const createEvent = async (ev: SkNewEvent): Promise<{ ok: boolean; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur' }
    const body: Record<string, unknown> = {
      name: ev.name,
      description: ev.description || undefined,
      scheduled_start_time: ev.startTime,
      privacy_level: 2,
      entity_type: ev.entityType
    }
    if (ev.entityType === 2) {
      body.channel_id = ev.channelId
    } else {
      body.channel_id = null
      body.entity_metadata = { location: ev.location || 'En ligne' }
      body.scheduled_end_time =
        ev.endTime || new Date(new Date(ev.startTime).getTime() + 3600_000).toISOString()
    }
    const r = await req(`/guilds/${guildId}/scheduled-events`, { method: 'POST', body })
    if (r.status >= 200 && r.status < 300) {
      pushLog(`événement créé : ${ev.name}`)
      emit()
      return { ok: true }
    }
    const e = errMsg(r)
    emit()
    return { ok: false, error: e }
  }
  const deleteEvent = async (eventId: string): Promise<{ ok: boolean; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur' }
    const r = await req(`/guilds/${guildId}/scheduled-events/${eventId}`, { method: 'DELETE' })
    if (r.status >= 200 && r.status < 300) {
      pushLog(`événement supprimé : ${eventId}`)
      emit()
      return { ok: true }
    }
    const e = errMsg(r)
    emit()
    return { ok: false, error: e }
  }

  const getWelcome = async (): Promise<SkWelcome | null> => {
    if (!guildId) return null
    const r = await req(`/guilds/${guildId}/welcome-screen`)
    if (r.status < 200 || r.status >= 300) {
      pushLog(`écran d'accueil indisponible (${r.status})`)
      return null
    }
    const d = r.json as Record<string, unknown>
    const chans = Array.isArray(d.welcome_channels) ? (d.welcome_channels as Record<string, unknown>[]) : []
    return {
      // welcome-screen GET does not return `enabled`; treat presence of data as on
      enabled: true,
      description: (d.description as string) ?? null,
      channels: chans.map((c) => ({
        channelId: String(c.channel_id),
        description: String(c.description ?? ''),
        emojiName: (c.emoji_name as string) ?? null,
        emojiId: (c.emoji_id as string) ?? null
      }))
    }
  }
  const setWelcome = async (w: SkWelcome): Promise<{ ok: boolean; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur' }
    const r = await req(`/guilds/${guildId}/welcome-screen`, {
      method: 'PATCH',
      body: {
        enabled: w.enabled,
        description: w.description || null,
        welcome_channels: w.channels.slice(0, 5).map((c) => ({
          channel_id: c.channelId,
          description: c.description,
          emoji_name: c.emojiName || null,
          emoji_id: c.emojiId || null
        }))
      }
    })
    if (r.status >= 200 && r.status < 300) {
      pushLog("écran d'accueil mis à jour")
      emit()
      return { ok: true }
    }
    const e = errMsg(r)
    emit()
    return { ok: false, error: e }
  }

  const getOnboarding = async (): Promise<SkOnboarding | null> => {
    if (!guildId) return null
    const r = await req(`/guilds/${guildId}/onboarding`)
    if (r.status < 200 || r.status >= 300) {
      pushLog(`onboarding indisponible (${r.status})`)
      return null
    }
    const d = r.json as Record<string, unknown>
    const prompts = Array.isArray(d.prompts) ? (d.prompts as Record<string, unknown>[]) : []
    return {
      enabled: d.enabled === true,
      mode: Number(d.mode ?? 0),
      defaultChannelIds: Array.isArray(d.default_channel_ids)
        ? (d.default_channel_ids as string[])
        : [],
      prompts: prompts.map((p) => ({
        id: String(p.id),
        title: String(p.title ?? ''),
        type: Number(p.type ?? 0),
        singleSelect: p.single_select === true,
        required: p.required === true,
        inOnboarding: p.in_onboarding === true,
        options: Array.isArray(p.options)
          ? (p.options as Record<string, unknown>[]).map((o) => ({
              id: String(o.id),
              title: String(o.title ?? ''),
              description: (o.description as string) ?? null,
              channelIds: Array.isArray(o.channel_ids) ? (o.channel_ids as string[]) : [],
              roleIds: Array.isArray(o.role_ids) ? (o.role_ids as string[]) : []
            }))
          : []
      }))
    }
  }
  const setOnboarding = async (
    o: Pick<SkOnboarding, 'enabled' | 'mode' | 'defaultChannelIds'>
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!guildId) return { ok: false, error: 'Aucun serveur' }
    // PUT replaces the whole resource: re-send the existing prompts unchanged so
    // we only toggle the top-level fields the UI exposes.
    const cur = await req(`/guilds/${guildId}/onboarding`)
    const prompts =
      cur.status >= 200 && cur.status < 300
        ? ((cur.json as Record<string, unknown>).prompts as unknown[]) ?? []
        : []
    const r = await req(`/guilds/${guildId}/onboarding`, {
      method: 'PUT',
      body: {
        prompts,
        default_channel_ids: o.defaultChannelIds,
        enabled: o.enabled,
        mode: o.mode
      }
    })
    if (r.status >= 200 && r.status < 300) {
      pushLog('onboarding mis à jour')
      emit()
      return { ok: true }
    }
    const e = errMsg(r)
    emit()
    return { ok: false, error: e }
  }

  loadSaved()

  // ------------------------------------------------------------------- IPC
  ipcMain.handle(SK.getState, () => state())

  ipcMain.handle(SK.connect, (_e, m: SkAuthMode, t: string) => connect(m, t))

  ipcMain.handle(SK.saveToken, async (_e, label: string, m: SkAuthMode, t: string): Promise<SkState> => {
    const clean = String(t ?? '').trim()
    if (!clean) return state()
    if (!safeStorage.isEncryptionAvailable()) {
      pushLog('sauvegarde impossible : chiffrement indisponible')
      return state()
    }
    // Best effort: capture the identity name for display (does not block saving).
    let name: string | null = null
    try {
      const res = await fetch(`${API}/users/@me`, {
        headers: { Authorization: m === 'bot' ? `Bot ${clean}` : clean }
      })
      if (res.ok) {
        const u = (await res.json()) as { username?: string; global_name?: string | null }
        name = u.global_name || u.username || null
      }
    } catch {
      /* ignore, save anyway */
    }
    const enc = safeStorage.encryptString(clean).toString('base64')
    const lbl = String(label ?? '').trim() || name || (m === 'bot' ? 'Bot' : 'Compte')
    savedRecs.push({ id: randomUUID(), label: lbl, mode: m, name, enc })
    persistSaved()
    pushLog(`token enregistré : ${lbl}`)
    emit()
    return state()
  })

  ipcMain.handle(SK.removeToken, (_e, id: string): SkState => {
    savedRecs = savedRecs.filter((r) => r.id !== id)
    persistSaved()
    emit()
    return state()
  })

  ipcMain.handle(SK.connectSaved, async (_e, id: string): Promise<{ ok: boolean; error?: string }> => {
    const rec = savedRecs.find((r) => r.id === id)
    if (!rec) return { ok: false, error: 'Token introuvable' }
    const t = decryptRec(rec)
    if (!t) return { ok: false, error: 'Déchiffrement impossible' }
    return connect(rec.mode, t)
  })

  ipcMain.handle(SK.disconnect, () => {
    token = ''
    identity = null
    guilds = []
    guildId = null
    structure = null
    pushLog('déconnecté')
    emit()
    return state()
  })

  ipcMain.handle(SK.selectGuild, async (_e, id: string) => {
    guildId = id
    structure = null
    emit()
    return loadStructure()
  })

  ipcMain.handle(SK.refresh, () => loadStructure())
  ipcMain.handle(SK.createRole, (_e, role: SkNewRole) => createRole(role))
  ipcMain.handle(SK.editRole, (_e, roleId: string, patch: SkRolePatch) => editRole(roleId, patch))
  ipcMain.handle(SK.editChannel, (_e, channelId: string, patch: SkChannelPatch) =>
    editChannel(channelId, patch)
  )
  ipcMain.handle(SK.setMemberNick, (_e, userId: string, nick: string) => setMemberNick(userId, nick))
  ipcMain.handle(SK.addMemberRole, (_e, userId: string, roleId: string) =>
    setMemberRole(userId, roleId, true)
  )
  ipcMain.handle(SK.removeMemberRole, (_e, userId: string, roleId: string) =>
    setMemberRole(userId, roleId, false)
  )
  ipcMain.handle(SK.deleteRole, (_e, roleId: string) => deleteRole(roleId))
  ipcMain.handle(SK.createChannel, (_e, ch: SkNewChannel) => createChannel(ch))
  ipcMain.handle(SK.deleteChannel, (_e, channelId: string) => deleteChannel(channelId))
  ipcMain.handle(SK.setOverwrite, (_e, ow: SkOverwrite) => setOverwrite(ow))
  ipcMain.handle(SK.exportBlueprint, () => exportBlueprint())
  ipcMain.handle(SK.applyBlueprint, (_e, bp: SkBlueprint) => applyBlueprint(bp))
  ipcMain.handle(SK.listWebhooks, () => listWebhooks())
  ipcMain.handle(SK.createWebhook, (_e, channelId: string, name: string) => createWebhook(channelId, name))
  ipcMain.handle(SK.deleteWebhook, (_e, webhookId: string) => deleteWebhook(webhookId))
  ipcMain.handle(SK.sendWebhook, (_e, url: string, content: string, username?: string) =>
    sendWebhook(url, content, username)
  )
  ipcMain.handle(SK.listEmojis, () => listEmojis())
  ipcMain.handle(SK.createEmoji, (_e, name: string, image: string) => createEmoji(name, image))
  ipcMain.handle(SK.deleteEmoji, (_e, emojiId: string) => deleteEmoji(emojiId))
  ipcMain.handle(SK.renameEmoji, (_e, emojiId: string, name: string) => renameEmoji(emojiId, name))
  ipcMain.handle(SK.emojiSlots, () => emojiSlots())
  ipcMain.handle(SK.exportEmojis, () => exportEmojis())
  ipcMain.handle(SK.listGuildEmojis, (_e, gid: string) => listGuildEmojis(gid))
  ipcMain.handle(SK.guildSecurity, () => guildSecurity())
  ipcMain.handle(SK.listBans, () => listBans())
  ipcMain.handle(SK.unbanMember, (_e, userId: string, reason?: string) => unbanMember(userId, reason))
  ipcMain.handle(SK.listAuditLog, (_e, actionType: number, before?: string) => listAuditLog(actionType, before))
  ipcMain.handle(SK.saveAuditReport, (_e, md: string) => saveAuditReport(md))
  ipcMain.handle(SK.copyEmoji, (_e, id: string, animated: boolean, name: string) => copyEmoji(id, animated, name))
  ipcMain.handle(SK.listMembers, (_e, query: string) => listMembers(query))
  ipcMain.handle(SK.kickMember, (_e, userId: string, reason?: string) => kickMember(userId, reason))
  ipcMain.handle(SK.banMember, (_e, userId: string, days: number, reason?: string) =>
    banMember(userId, days, reason)
  )
  ipcMain.handle(SK.timeoutMember, (_e, userId: string, minutes: number, reason?: string) =>
    timeoutMember(userId, minutes, reason)
  )
  ipcMain.handle(SK.listEvents, () => listEvents())
  ipcMain.handle(SK.createEvent, (_e, ev: SkNewEvent) => createEvent(ev))
  ipcMain.handle(SK.deleteEvent, (_e, eventId: string) => deleteEvent(eventId))
  ipcMain.handle(SK.getWelcome, () => getWelcome())
  ipcMain.handle(SK.setWelcome, (_e, w: SkWelcome) => setWelcome(w))
  ipcMain.handle(SK.getOnboarding, () => getOnboarding())
  ipcMain.handle(
    SK.setOnboarding,
    (_e, o: Pick<SkOnboarding, 'enabled' | 'mode' | 'defaultChannelIds'>) => setOnboarding(o)
  )

  return () => {
    for (const ch of Object.values(SK)) {
      if (ch !== SK.event) ipcMain.removeHandler(ch)
    }
    token = ''
  }
}
