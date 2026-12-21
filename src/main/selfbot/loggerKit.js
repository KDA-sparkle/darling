// Shared by the logger modules: tell a real edit from a silent refresh, post to
// a webhook, and turn failures into a message that names the actual problem.

const WEBHOOK_RE = /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//
const REQUEST_TIMEOUT_MS = 15000
const RETRY_MAX_MS = 10000
const REPEAT_WINDOW_MS = 60000
const FRESH_EDIT_MS = 60000

/**
 * Discord also sends MESSAGE_UPDATE when a link preview is refreshed, which
 * happens in bursts when a channel is opened. For a message that is not cached
 * the old content is null, so comparing contents alone reports a false edit.
 * There, only a recent edited_timestamp proves that somebody edited it.
 */
export function isRealEdit(before, after, now = Date.now()) {
  if (!after || typeof after.content !== 'string') return false
  if (before && typeof before.content === 'string') return before.content !== after.content
  return !!after.editedTimestamp && now - after.editedTimestamp < FRESH_EDIT_MS
}

/** A webhook URL holds a secret: never let it reach a log. */
function redact(text) {
  return String(text).replace(/webhooks\/\S+/g, 'webhooks/***')
}

const NETWORK = {
  ENOTFOUND: 'réseau : adresse introuvable (pas d’internet ou DNS)',
  EAI_AGAIN: 'réseau : DNS indisponible',
  ECONNREFUSED: 'réseau : connexion refusée',
  ECONNRESET: 'réseau : connexion coupée',
  ETIMEDOUT: 'réseau : délai dépassé',
  UND_ERR_CONNECT_TIMEOUT: 'réseau : délai dépassé'
}

/** One line that says which kind of failure this is. */
export function describeError(err) {
  if (typeof err === 'string') return redact(err)
  if (!err) return 'erreur inconnue'
  const code = (err.cause && err.cause.code) || err.code
  if (NETWORK[code]) return NETWORK[code]
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return 'réseau : Discord ne répond pas (délai dépassé)'
  const message = redact(err.message || String(err))
  const http = err.httpStatus || err.status
  if (http) return `Discord a refusé (HTTP ${http}${code ? `, code ${code}` : ''}) : ${message}`
  if (message === 'fetch failed') return `réseau : requête échouée${code ? ` (${code})` : ''}`
  if (err instanceof TypeError || err instanceof ReferenceError || err instanceof RangeError) {
    const at = String(err.stack || '').split('\n')[1]
    const where = at && at.match(/([\w.-]+:\d+):\d+\)?$/)
    return `bug interne (${err.name}) : ${message}${where ? ` [${where[1]}]` : ''}`
  }
  return message
}

function describeStatus(status) {
  if (status === 400) return 'message refusé par Discord (HTTP 400, contenu invalide)'
  if (status === 401 || status === 403) return `accès refusé (HTTP ${status}, l’URL du webhook n’est plus valable)`
  if (status === 404) return 'webhook introuvable (HTTP 404, il a été supprimé)'
  if (status === 429) return 'trop de messages d’un coup (HTTP 429, limite Discord)'
  if (status >= 500) return `panne côté Discord (HTTP ${status})`
  return `réponse inattendue (HTTP ${status})`
}

/** Post to a webhook. Waits and retries once when Discord asks to slow down. */
export async function postWebhook(rawUrl, payload) {
  const url = String(rawUrl || '').trim()
  if (!url) return { ok: false, error: 'aucune URL configurée' }
  if (!WEBHOOK_RE.test(url)) return { ok: false, error: 'URL invalide (elle doit commencer par https://discord.com/api/webhooks/)' }
  try {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      })
      if (res.ok) return { ok: true }
      if (res.status === 429 && attempt === 0) {
        const wait = Number(res.headers.get('retry-after')) * 1000
        if (wait > 0 && wait <= RETRY_MAX_MS) {
          await new Promise((resolve) => setTimeout(resolve, wait))
          continue
        }
      }
      return { ok: false, error: describeStatus(res.status) }
    }
  } catch (err) {
    return { ok: false, error: describeError(err) }
  }
}

/**
 * Error logger for a driver: `fail(what, err)`. The same error is written at
 * most once a minute, then with the number of repeats, so a dead webhook does
 * not flood the log.
 */
export function makeFail(driver) {
  const seen = new Map()
  return (what, err) => {
    const text = `${what} : ${describeError(err)}`
    const now = Date.now()
    const last = seen.get(text)
    if (last && now - last.at < REPEAT_WINDOW_MS) {
      last.muted++
      return
    }
    if (seen.size > 50) seen.clear()
    seen.set(text, { at: now, muted: 0 })
    driver.log('error', last && last.muted ? `${text} (répété ${last.muted} fois)` : text)
  }
}
