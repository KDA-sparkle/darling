/**
 * Sanitization for exported diagnostic reports. Removes credentials, tokens,
 * cookies, e-mail addresses and the Windows user name from any value.
 */

const SENSITIVE_KEY = /token|secret|password|passwd|cookie|authorization|auth|session[_-]?id|credential|api[_-]?key/i

const PATTERNS: [RegExp, string][] = [
  // Discord-style bot/user tokens (three dot-separated base64url segments).
  [/[A-Za-z\d_-]{23,28}\.[A-Za-z\d_-]{6,7}\.[A-Za-z\d_-]{27,40}/g, '[REDACTED_TOKEN]'],
  [/mfa\.[A-Za-z\d_-]{20,}/g, '[REDACTED_TOKEN]'],
  // JWTs.
  [/eyJ[A-Za-z\d_-]{8,}\.[A-Za-z\d_-]{8,}\.[A-Za-z\d_-]{8,}/g, '[REDACTED_TOKEN]'],
  [/\b(Bearer|Bot|Basic)\s+[A-Za-z\d._~+/=-]{8,}/gi, '$1 [REDACTED]'],
  [/[A-Za-z\d._%+-]+@[A-Za-z\d.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]'],
  // Windows / POSIX home directories.
  [/([A-Za-z]:[\\/]+Users[\\/]+)[^\\/\s"']+/gi, '$1<user>'],
  [/(\/(?:home|Users)\/)[^/\s"']+/g, '$1<user>'],
  // Query-string secrets.
  [/([?&](?:token|key|secret|code|signature|sig)=)[^&\s"']+/gi, '$1[REDACTED]']
]

export function redactString(input: string, extraSecrets: string[] = []): string {
  let out = input
  for (const s of extraSecrets) {
    if (s && s.length >= 3) out = out.split(s).join('[REDACTED]')
  }
  for (const [re, rep] of PATTERNS) out = out.replace(re, rep)
  return out
}

export function redact<T>(value: T, extraSecrets: string[] = [], depth = 0): T {
  if (depth > 20) return '[TRUNCATED]' as T
  if (typeof value === 'string') return redactString(value, extraSecrets) as T
  if (Array.isArray(value)) return value.map((v) => redact(v, extraSecrets, depth + 1)) as T
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY.test(k) ? '[REDACTED]' : redact(v, extraSecrets, depth + 1)
    }
    return out as T
  }
  return value
}
