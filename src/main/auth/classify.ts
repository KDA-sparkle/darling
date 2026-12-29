// Classement des réponses et des erreurs d'authentification Discord.
//
// Avant, tout échec devenait « token invalide » : un 429, un 5xx ou une coupure
// réseau faisaient croire à un token mort, et un blocage Cloudflare laissait le
// compte en erreur sans rien tenter. Ici chaque échec reçoit un verdict, et seul
// INVALID_CREDENTIAL veut dire que le token est vraiment refusé.
//
// Rien de secret ne passe par ce fichier : on ne lit que le statut, quelques
// en-têtes et le champ `code` du JSON de Discord, jamais le corps complet.

export type Verdict =
  | { kind: 'OK' }
  | { kind: 'INVALID_CREDENTIAL'; discordCode: string | null }
  | { kind: 'RATE_LIMITED'; retryAfterMs: number }
  | { kind: 'BLOCKED'; mitigated: boolean; discordCode: string | null }
  | { kind: 'RESTRICTED'; discordCode: string | null }
  | { kind: 'NETWORK'; code: string }
  | { kind: 'SERVER'; status: number }
  | { kind: 'UNKNOWN'; status: number }

/** Les en-têtes dont on a besoin, sous une forme que fetch et la lib fournissent. */
export interface HeaderReader {
  get(name: string): string | null
}

const NETWORK_CODES = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ECONNRESET',
  'ECONNABORTED',
  'ETIMEDOUT',
  'EPIPE',
  'EPROTO',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'DEPTH_ZERO_SELF_SIGNED_CERT'
])
const isNetworkCode = (code: string): boolean =>
  NETWORK_CODES.has(code) || code.startsWith('CERT_') || code.startsWith('UND_ERR_') || code.startsWith('ERR_TLS_') || code.startsWith('ERR_SSL_')

const DEFAULT_RETRY_MS = 5000

// 401 « Unauthorized » de Discord : le code 40001 dit que le token est mort. Le
// code 0 (ou aucun corps) ne le dit que sur /users/@me, la route qui vérifie le
// token lui-même : ailleurs, Discord le renvoie aussi à un token valide qu'une
// route refuse (vu sur /quests/@me pour un compte adulte dont /users/@me passe).
// Tout autre cas est une restriction, jamais une mort automatique du token.
const DEAD_TOKEN_CODES = new Set(['40001'])
const BARE_CODES = new Set(['0'])

// Page de défi ou de blocage Cloudflare (le corps n'est jamais gardé, seulement testé).
const CLOUDFLARE_BODY = /cloudflare|cf-ray|cf-chl|just a moment|attention required|challenge-platform/i

function codeOf(body: unknown): string | null {
  if (body && typeof body === 'object' && 'code' in body) {
    const c = (body as { code: unknown }).code
    if (typeof c === 'number' || typeof c === 'string') return String(c)
  }
  return null
}

/** Retry-After : secondes, ou date HTTP. null si absent ou illisible. */
export function parseRetryAfter(value: string | null | undefined, now = Date.now()): number | null {
  if (!value) return null
  const secs = Number(value)
  if (Number.isFinite(secs) && secs >= 0) return Math.ceil(secs * 1000)
  const at = Date.parse(value)
  if (Number.isFinite(at)) return Math.max(0, at - now)
  return null
}

function retryAfterOf(headers: HeaderReader | null, body: unknown): number {
  // Discord met retry_after en secondes (décimales) dans le JSON ; l'en-tête
  // Retry-After peut être en secondes ou une date HTTP.
  if (body && typeof body === 'object' && 'retry_after' in body) {
    const s = Number((body as { retry_after: unknown }).retry_after)
    if (Number.isFinite(s) && s >= 0) return Math.ceil(s * 1000)
  }
  return parseRetryAfter(headers?.get('retry-after')) ?? DEFAULT_RETRY_MS
}

/**
 * Verdict d'une réponse HTTP de Discord. `body` est le JSON déjà lu, ou null
 * quand la réponse n'était pas du JSON ; `cloudflareBody` dit si le corps non
 * JSON ressemblait à une page Cloudflare.
 */
export function classifyHttp(
  status: number,
  headers: HeaderReader | null,
  body: unknown,
  cloudflareBody = false,
  /** true seulement pour la réponse de /users/@me : un 401 nu y veut dire token mort. */
  identityCheck = false
): Verdict {
  if (status >= 200 && status < 300) return { kind: 'OK' }
  const discordCode = codeOf(body)
  if (status === 401) {
    const bare = discordCode === null || BARE_CODES.has(discordCode)
    return DEAD_TOKEN_CODES.has(discordCode ?? '') || (identityCheck && bare)
      ? { kind: 'INVALID_CREDENTIAL', discordCode }
      : { kind: 'RESTRICTED', discordCode }
  }
  if (status === 429) return { kind: 'RATE_LIMITED', retryAfterMs: retryAfterOf(headers, body) }
  if (status === 403) {
    // `cf-mitigated` ou une page Cloudflare : défi ou blocage, pas le token.
    const mitigated = !!headers?.get('cf-mitigated') || cloudflareBody
    if (mitigated) return { kind: 'BLOCKED', mitigated: true, discordCode }
    // 403 Discord sans mitigation : accès refusé à cette ressource (vérification,
    // portée, restriction), le token n'est pas en cause.
    return { kind: 'RESTRICTED', discordCode }
  }
  if (status >= 500) return { kind: 'SERVER', status }
  return { kind: 'UNKNOWN', status }
}

/** Verdict d'une réponse fetch : lit le JSON s'il y en a, sans garder le corps. */
export async function classifyResponse(res: Response, identityCheck = false): Promise<Verdict> {
  if (res.ok) return { kind: 'OK' }
  let body: unknown = null
  let cloudflareBody = false
  try {
    const text = (await res.text()).slice(0, 4096)
    // JSON annoncé, ou un corps qui en a l'air : un proxy qui perd l'en-tête ne
    // doit pas faire passer une restriction (401 + code) pour un token mort.
    if ((res.headers.get('content-type') ?? '').includes('application/json') || /^\s*[{[]/.test(text)) {
      try {
        body = JSON.parse(text)
      } catch {
        body = null
      }
    } else cloudflareBody = CLOUDFLARE_BODY.test(text)
  } catch {
    /* corps illisible : on classe sur le statut seul */
  }
  return classifyHttp(res.status, res.headers, body, cloudflareBody, identityCheck)
}

/** Verdict d'une erreur levée : réseau, délai, erreur de la lib discord.js. */
export function classifyError(err: unknown): Verdict {
  if (!err || typeof err !== 'object') return { kind: 'NETWORK', code: 'UNKNOWN' }
  const e = err as {
    name?: string
    code?: unknown
    httpStatus?: unknown
    status?: unknown
    timeout?: unknown
    message?: unknown
    cause?: { code?: unknown; name?: string }
    tokenInvalid?: unknown
  }
  if (e.tokenInvalid === true || e.code === 'TOKEN_INVALID') return { kind: 'INVALID_CREDENTIAL', discordCode: null }
  // RateLimitError de la lib : `timeout` en ms.
  if (e.name === 'RateLimitError') {
    const t = Number(e.timeout)
    return { kind: 'RATE_LIMITED', retryAfterMs: Number.isFinite(t) && t > 0 ? t : DEFAULT_RETRY_MS }
  }
  // DiscordAPIError : httpStatus + code Discord. HTTPError : code = statut.
  const http = Number(e.httpStatus ?? e.status ?? (e.name === 'HTTPError' ? e.code : NaN))
  if (Number.isFinite(http) && http >= 100) {
    const body = e.name === 'DiscordAPIError' && e.code !== undefined ? { code: e.code } : null
    return classifyHttp(http, null, body)
  }
  const msg = typeof e.message === 'string' ? e.message : ''
  // Poignée de main WebSocket refusée (lib ws) : « Unexpected server response: 403 ».
  // Ni corps ni en-têtes n'y sont lisibles ; la passerelle est derrière
  // Cloudflare et Discord n'y répond jamais par un 403 JSON : c'est un blocage.
  const ws = msg.match(/Unexpected server response: (\d{3})/)
  if (ws) {
    const st = Number(ws[1])
    return st === 403 ? { kind: 'BLOCKED', mitigated: false, discordCode: null } : classifyHttp(st, null, null)
  }
  if (e.name === 'TimeoutError' || e.name === 'AbortError' || e.cause?.name === 'AbortError') return { kind: 'NETWORK', code: 'TIMEOUT' }
  const code = String(e.cause?.code ?? e.code ?? '')
  if (code && isNetworkCode(code)) return { kind: 'NETWORK', code }
  if (/timeout/i.test(msg)) return { kind: 'NETWORK', code: 'TIMEOUT' }
  if (msg === 'fetch failed') return { kind: 'NETWORK', code: code || 'FETCH_FAILED' }
  return { kind: 'UNKNOWN', status: 0 }
}

/** Échec passager : réessayer plus tard a un sens, le token n'est pas en cause. */
export function isTransient(v: Verdict): boolean {
  return v.kind === 'RATE_LIMITED' || v.kind === 'NETWORK' || v.kind === 'SERVER' || v.kind === 'BLOCKED'
}

/** Code court et stable pour l'IPC (le renderer connaît déjà 'invalid-token'). */
export function verdictCode(v: Verdict): string {
  switch (v.kind) {
    case 'OK':
      return 'ok'
    case 'INVALID_CREDENTIAL':
      return 'invalid-token'
    case 'RATE_LIMITED':
      return 'rate-limited'
    case 'BLOCKED':
      return 'blocked'
    case 'RESTRICTED':
      return 'restricted'
    case 'NETWORK':
      return 'network'
    case 'SERVER':
      return 'server'
    case 'UNKNOWN':
      return 'unknown'
  }
}

/** Phrase lisible, en français comme les autres messages du main. */
export function verdictText(v: Verdict): string {
  switch (v.kind) {
    case 'OK':
      return 'OK'
    case 'INVALID_CREDENTIAL':
      return 'Token invalide.'
    case 'RATE_LIMITED':
      return `Discord limite les requêtes, réessaie dans ${Math.max(1, Math.round(v.retryAfterMs / 1000))} s.`
    case 'BLOCKED':
      return v.mitigated
        ? 'Bloqué par Cloudflare (défi navigateur demandé).'
        : 'Connexion refusée par Cloudflare (HTTP 403).'
    case 'RESTRICTED':
      return `Accès refusé par Discord${v.discordCode ? ` (code ${v.discordCode})` : ''} : compte restreint ou vérification demandée, le token n'est pas en cause.`
    case 'NETWORK':
      return v.code === 'TIMEOUT' ? 'Discord ne répond pas (délai dépassé).' : `Problème réseau (${v.code}).`
    case 'SERVER':
      return `Panne côté Discord (HTTP ${v.status}).`
    case 'UNKNOWN':
      return v.status ? `Réponse inattendue de Discord (HTTP ${v.status}).` : 'Erreur inconnue.'
  }
}
