// Source unique de l'identité client. Aucun autre fichier ne doit redéclarer
// une version, un build ou un user-agent.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { randomUUID } from 'node:crypto'

const API_PROPS = 'https://cordapi.dolfi.es/api/v2/properties/windows'
const CACHE_TTL_MS = 24 * 60 * 60 * 1000

// Valeurs du vrai client stable au 2026-12-25 (alignées sur cordapi, que le REST
// interroge en direct). À rafraîchir quand cordapi avance, pour que la gateway
// (set figé) et le REST (cordapi live) présentent toujours le même build.
export const CLIENT_VERSION = '1.0.9275'
export const CLIENT_BUILD_NUMBER = 700817
export const NATIVE_BUILD_NUMBER = 101988
export const OS_VERSION = '10.0.26100'
export const OS_SDK_VERSION = '26100'
export const BROWSER_VERSION = '44.13.2'
export const LOCALE = 'en-US'
export const TIMEZONE = 'Europe/Paris'

export const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) discord/1.0.9275 Chrome/152.0.7977.169 ' +
  'Electron/44.13.2 Safari/537.36'

// Identité d'IDENTIFY : GELÉE. Rien ici ne dépend du build courant, c'est ce qui
// garantit que deux lancements présentent exactement la même carte d'identité.
// Elle doit être complète : la lib fusionne en profondeur (mergeDefault) et ne
// remplit que les clés absentes, donc un objet partiel laisserait passer ses
// propres valeurs périmées (1.0.9210 / 455964 / 69976).
export const IDENTIFY_PROPERTIES = Object.freeze({
  os: 'Windows',
  browser: 'Discord Client',
  device: 'Windows',
  system_locale: LOCALE,
  browser_user_agent: USER_AGENT,
  browser_version: BROWSER_VERSION,
  os_version: OS_VERSION,
  os_sdk_version: OS_SDK_VERSION,
  client_version: CLIENT_VERSION,
  client_build_number: CLIENT_BUILD_NUMBER,
  native_build_number: NATIVE_BUILD_NUMBER,
  has_client_mods: false,
  client_event_source: null,
  client_app_state: 'focused'
})

const FALLBACK_PROPS: Record<string, unknown> = { ...IDENTIFY_PROPERTIES }

const LAUNCH_SIGNATURE = randomUUID()

let cachePath = ''

/** À appeler une fois au démarrage du main, avec app.getPath('userData'). */
export function setIdentityCacheDir(dir: string): void {
  cachePath = join(dir, 'client-identity.json')
}

interface Cached {
  at: number
  props: Record<string, unknown>
}

function readCache(): Cached | null {
  if (!cachePath) return null
  try {
    return JSON.parse(readFileSync(cachePath, 'utf8')) as Cached
  } catch {
    return null
  }
}

function writeCache(props: Record<string, unknown>): void {
  if (!cachePath) return
  try {
    mkdirSync(dirname(cachePath), { recursive: true })
    writeFileSync(cachePath, JSON.stringify({ at: Date.now(), props }))
  } catch {
    /* disque en lecture seule : on continue sans cache */
  }
}

const RETRY_MS = 5 * 60 * 1000
let inflight: Promise<Record<string, unknown>> | null = null
let expiresAt = 0

/**
 * Tuple complet pour le REST. Toujours atomique : distant, sinon dernier connu
 * (même expiré), sinon fallback. Jamais un mélange frais/périmé.
 */
export function resolveClientProps(): Promise<Record<string, unknown>> {
  if (!inflight || Date.now() >= expiresAt) {
    expiresAt = Date.now() + CACHE_TTL_MS
    inflight = (async () => {
      const cached = readCache()
      if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.props

      try {
        const r = await fetch(API_PROPS, {
          method: 'POST',
          body: '{}',
          headers: { 'content-type': 'application/json', 'user-agent': USER_AGENT },
          signal: AbortSignal.timeout(8000)
        })
        const j = (await r.json()) as { properties?: Record<string, unknown> }
        if (j.properties && typeof j.properties === 'object') {
          writeCache(j.properties)
          return j.properties
        }
      } catch {
        /* on retombe sur le cache */
      }

      // distant KO : on garde le dernier connu même expiré, sinon le fallback,
      // et on retente dans quelques minutes
      expiresAt = Date.now() + RETRY_MS
      return cached?.props ?? { ...FALLBACK_PROPS }
    })()
  }
  return inflight
}

/**
 * Encode l'en-tête X-Super-Properties.
 *
 * `opts` est optionnel pour que les appels à un seul argument continuent de
 * compiler. Les tests se font sur `undefined` et non sur la véracité : une
 * session heartbeat peut être une chaîne vide légitime, et l'omettre du payload
 * serait une différence visible côté Discord.
 */
export function buildSuperProperties(
  props: Record<string, unknown>,
  opts: { launchSignature?: string; heartbeatSession?: string } = {}
): string {
  const out: Record<string, unknown> = {
    ...props,
    client_launch_id: randomUUID(),
    launch_signature: opts.launchSignature ?? LAUNCH_SIGNATURE
  }

  if (opts.heartbeatSession !== undefined) {
    out.client_heartbeat_session_id = opts.heartbeatSession
  }

  return Buffer.from(JSON.stringify(out), 'utf8').toString('base64')
}

/**
 * Carte d'IDENTIFY pour la gateway, tirée des props live (cordapi) comme le REST,
 * pour que gateway et REST présentent TOUJOURS le même build sans entretien.
 *
 * Forme identique au set figé : on garde exactement ses clés et, pour chacune,
 * on prend la valeur live si elle existe, sinon celle du set figé. Aucune clé
 * n'est ajoutée ni retirée, donc le payload reste celui qui fonctionne
 * aujourd'hui, avec seulement la version et le build mis à jour. En cas d'échec
 * du résolveur, on retombe sur le set figé.
 */
export async function resolveIdentifyProperties(): Promise<Record<string, unknown>> {
  try {
    const live = await resolveClientProps()
    const out: Record<string, unknown> = {}
    for (const [k, frozen] of Object.entries(IDENTIFY_PROPERTIES)) {
      out[k] = live[k] !== undefined && live[k] !== null ? live[k] : frozen
    }
    return out
  } catch {
    return { ...IDENTIFY_PROPERTIES }
  }
}