// Source unique de l'identité client. Aucun autre fichier ne doit redéclarer
// une version, un build ou un user-agent.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { BrowserWindow } from 'electron'
import { onSevereVerdict, setBuildNumberSource } from '../auth/diagnostics'

const API_PROPS = 'https://cordapi.dolfi.es/api/v2/properties/windows'
// 6 h : un build qui avance est repris dans la journée, sans interroger cordapi
// à chaque requête.
const CACHE_TTL_MS = 6 * 60 * 60 * 1000

// Valeurs du vrai client stable au 2026-12-25 (alignées sur cordapi, que le REST
// interroge en direct). À rafraîchir quand cordapi avance, pour que la gateway
// (set figé) et le REST (cordapi live) présentent toujours le même build.
export const CLIENT_VERSION = '1.0.9275'
export const CLIENT_BUILD_NUMBER = 700817
export const NATIVE_BUILD_NUMBER = 101988
export const OS_VERSION = '10.0.26100'
export const OS_SDK_VERSION = '26100'
export const BROWSER_VERSION = '44.13.2'
// Langue et fuseau du système, comme le vrai client, au lieu d'un couple figé.
// La langue est ramenée à un code que Discord connaît (fr-FR -> fr, en -> en-US).
const DISCORD_LOCALES = new Set([
  'id', 'da', 'de', 'en-GB', 'en-US', 'es-ES', 'es-419', 'fr', 'hr', 'it', 'lt', 'hu', 'nl', 'no', 'pl',
  'pt-BR', 'ro', 'fi', 'sv-SE', 'vi', 'tr', 'cs', 'el', 'bg', 'ru', 'uk', 'hi', 'th', 'zh-CN', 'ja', 'zh-TW', 'ko'
])
function systemIntl(): { locale: string; timeZone: string } {
  try {
    const o = Intl.DateTimeFormat().resolvedOptions()
    return { locale: o.locale || 'en-US', timeZone: o.timeZone || 'Europe/Paris' }
  } catch {
    return { locale: 'en-US', timeZone: 'Europe/Paris' }
  }
}
export function toDiscordLocale(locale: string): string {
  if (DISCORD_LOCALES.has(locale)) return locale
  const lang = locale.split('-')[0]
  if (DISCORD_LOCALES.has(lang)) return lang
  if (lang === 'en') return 'en-US'
  if (lang === 'es') return 'es-ES'
  if (lang === 'pt') return 'pt-BR'
  if (lang === 'zh') return 'zh-CN'
  if (lang === 'sv') return 'sv-SE'
  return 'en-US'
}
const SYSTEM = systemIntl()
export const LOCALE = toDiscordLocale(SYSTEM.locale)
export const TIMEZONE = SYSTEM.timeZone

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
// Un lancement = un client_launch_id, comme le vrai client : il ne change qu'au
// redémarrage. En tirer un nouveau à chaque requête faisait de chaque appel REST
// un « lancement » différent.
const LAUNCH_ID = randomUUID()

// Un INVALID_CREDENTIAL ou un BLOCKED peut venir d'un build devenu trop vieux :
// le prochain appel ignore alors le cache et redemande le tuple à cordapi.
let revalidate = false
onSevereVerdict(() => {
  revalidate = true
  expiresAt = 0
})
setBuildNumberSource(() => {
  const b = Number(lastProps?.client_build_number)
  return Number.isFinite(b) && b > 0 ? b : CLIENT_BUILD_NUMBER
})

/** Ce que le diagnostic montre de l'identité courante : date du tuple et build. */
export function clientPropsInfo(): { at: number | null; buildNumber: number } {
  const b = Number(lastProps?.client_build_number)
  return { at: lastAt, buildNumber: Number.isFinite(b) && b > 0 ? b : CLIENT_BUILD_NUMBER }
}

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
let lastProps: Record<string, unknown> | null = null
let lastAt: number | null = null
const keep = (props: Record<string, unknown>, at: number | null): Record<string, unknown> => {
  lastProps = props
  lastAt = at
  return props
}

/**
 * Tuple complet pour le REST. Toujours atomique : distant, sinon dernier connu
 * (même expiré), sinon fallback. Jamais un mélange frais/périmé.
 */
export function resolveClientProps(): Promise<Record<string, unknown>> {
  if (!inflight || Date.now() >= expiresAt) {
    expiresAt = Date.now() + CACHE_TTL_MS
    inflight = (async () => {
      const cached = readCache()
      const force = revalidate
      revalidate = false
      if (!force && cached && Date.now() - cached.at < CACHE_TTL_MS) {
        // le cache disque expire 24 h après SA date, pas 24 h après sa lecture :
        // sinon un cache vieux de 23 h restait servi jusqu'à 47 h
        expiresAt = cached.at + CACHE_TTL_MS
        return keep(cached.props, cached.at)
      }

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
          return keep(j.properties, Date.now())
        }
      } catch {
        /* on retombe sur le cache */
      }

      // distant KO : on garde le dernier connu même expiré, sinon le fallback,
      // et on retente dans quelques minutes
      expiresAt = Date.now() + RETRY_MS
      return cached ? keep(cached.props, cached.at) : keep({ ...FALLBACK_PROPS }, null)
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
    client_launch_id: LAUNCH_ID,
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
// L'état de l'app au moment de l'IDENTIFY, comme le vrai client : 'focused'
// quand une de ses fenêtres a le focus, 'unfocused' sinon.
function appState(): 'focused' | 'unfocused' {
  try {
    return BrowserWindow.getAllWindows().some((w) => !w.isDestroyed() && w.isFocused()) ? 'focused' : 'unfocused'
  } catch {
    return 'focused'
  }
}

export async function resolveIdentifyProperties(): Promise<Record<string, unknown>> {
  try {
    const live = await resolveClientProps()
    const out: Record<string, unknown> = {}
    for (const [k, frozen] of Object.entries(IDENTIFY_PROPERTIES)) {
      out[k] = live[k] !== undefined && live[k] !== null ? live[k] : frozen
    }
    out.client_app_state = appState()
    return out
  } catch {
    return { ...IDENTIFY_PROPERTIES, client_app_state: appState() }
  }
}