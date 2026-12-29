// Journal de diagnostic de l'authentification : un événement = une ligne JSON.
// Chaque opération (connexion, rafraîchissement, lecture du coffre) tire un
// `corr` au départ et le passe à tous ses événements, pour pouvoir suivre une
// panne de bout en bout. Rien de secret n'y entre : les comptes sont hachés, les
// tokens réduits à une empreinte, et `message` est nettoyé avant écriture.
import { randomUUID } from 'node:crypto'
import { accountHash } from './fingerprint'
import type { Verdict } from './classify'

export type Severity = 'debug' | 'info' | 'warn' | 'error'

export interface AuthEvent {
  ts: string
  severity: Severity
  component: string
  provider: 'user-token'
  operation: string
  corr: string | null
  account: string | null
  fp: string | null
  storedFp: string | null
  prevFp: string | null
  verdict: Verdict['kind'] | string | null
  status: number | null
  discordCode: string | null
  retryAfterMs: number | null
  uaHash: string | null
  partitionPresent: boolean | null
  buildNumber: number | null
  mintedAt: number | null
  lastOkAt: number | null
  recoveryAction: string | null
  recoveryResult: string | null
  message: string | null
}

export type AuthEventInput = Partial<Omit<AuthEvent, 'ts' | 'account' | 'provider'>> & {
  severity: Severity
  component: string
  operation: string
  /** L'id du compte en clair : il est haché ici, jamais écrit tel quel. */
  accountId?: string | null
}

export const newCorr = (): string => randomUUID()

// Ce qui ne doit jamais atteindre un journal, même glissé dans un message
// d'erreur : tokens, en-têtes Authorization, cookies Cloudflare, webhooks.
const SECRET_PATTERNS: [RegExp, string][] = [
  [/authorization["']?\s*[:=]\s*["']?[^\s"',;]+/gi, 'authorization=***'],
  [/\bmfa\.[\w-]{20,}/g, '***'],
  [/\b[\w-]{23,28}\.[\w-]{6,7}\.[\w-]{25,}\b/g, '***'],
  [/\b(cf_clearance|__dcfduid|__sdcfduid|__cfruid)=[^;\s]+/g, '$1=***'],
  [/webhooks\/\S+/g, 'webhooks/***']
]

export function sanitize(text: unknown, max = 300): string {
  let s = String(text ?? '')
  for (const [re, by] of SECRET_PATTERNS) s = s.replace(re, by)
  return s.length > max ? s.slice(0, max) + '…' : s
}

type Sink = (line: string, severity: Severity) => void
let sink: Sink | null = null
let buildNumber: () => number | null = () => null
const severeListeners = new Set<() => void>()

/** Où vont les lignes. Par défaut : le fichier de log `authdiag` du main. */
export function setDiagnosticsSink(fn: Sink | null): void {
  sink = fn
}

/** Le build client courant, ajouté à chaque événement (fourni par clientIdentity). */
export function setBuildNumberSource(fn: () => number | null): void {
  buildNumber = fn
}

/** Prévenu quand Discord refuse un token ou qu'on est bloqué : l'identité client
 *  est alors revalidée au prochain appel. */
export function onSevereVerdict(cb: () => void): () => void {
  severeListeners.add(cb)
  return () => severeListeners.delete(cb)
}

async function defaultSink(): Promise<Sink> {
  const { moduleLog } = await import('../logging')
  const log = moduleLog('authdiag')
  return (line, severity) => {
    if (severity === 'error') log.error(line)
    else if (severity === 'warn') log.warn(line)
    else log.info(line)
  }
}
let defaultSinkP: Promise<Sink> | null = null

export function authEvent(input: AuthEventInput): AuthEvent {
  const { accountId, ...rest } = input
  const ev: AuthEvent = {
    ts: new Date().toISOString(),
    severity: rest.severity,
    component: rest.component,
    provider: 'user-token',
    operation: rest.operation,
    corr: rest.corr ?? null,
    account: accountId ? accountHash(accountId) : null,
    fp: rest.fp ?? null,
    storedFp: rest.storedFp ?? null,
    prevFp: rest.prevFp ?? null,
    verdict: rest.verdict ?? null,
    status: rest.status ?? null,
    discordCode: rest.discordCode ?? null,
    retryAfterMs: rest.retryAfterMs ?? null,
    uaHash: rest.uaHash ?? null,
    partitionPresent: rest.partitionPresent ?? null,
    buildNumber: rest.buildNumber ?? buildNumber(),
    mintedAt: rest.mintedAt ?? null,
    lastOkAt: rest.lastOkAt ?? null,
    recoveryAction: rest.recoveryAction ?? null,
    recoveryResult: rest.recoveryResult ?? null,
    message: rest.message === undefined || rest.message === null ? null : sanitize(rest.message)
  }
  const line = JSON.stringify(ev)
  if (sink) sink(line, ev.severity)
  else {
    defaultSinkP ??= defaultSink()
    void defaultSinkP.then((s) => s(line, ev.severity)).catch(() => undefined)
  }
  if (ev.verdict === 'INVALID_CREDENTIAL' || ev.verdict === 'BLOCKED') {
    for (const cb of severeListeners) {
      try {
        cb()
      } catch {
        /* un abonné ne casse pas le journal */
      }
    }
  }
  return ev
}

/** Les champs d'un verdict, à étaler dans un événement. */
export function verdictFields(v: Verdict, status: number | null = null): Pick<AuthEventInput, 'verdict' | 'status' | 'discordCode' | 'retryAfterMs'> {
  return {
    verdict: v.kind,
    status: status ?? ('status' in v ? v.status : null),
    discordCode: 'discordCode' in v ? v.discordCode : null,
    retryAfterMs: v.kind === 'RATE_LIMITED' ? v.retryAfterMs : null
  }
}
