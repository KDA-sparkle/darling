import { classifyError, classifyHttp, classifyResponse, isTransient, parseRetryAfter, verdictText } from '../../src/main/auth/classify'
import { response } from './helpers'

const h = (o: Record<string, string>) => new Headers(o)

describe('classifyHttp', () => {
  it('401 + 40001 : token refusé', () => {
    expect(classifyHttp(401, null, { code: 40001 })).toEqual({ kind: 'INVALID_CREDENTIAL', discordCode: '40001' })
  })
  it('401 code 0 sur /users/@me : token mort', () => {
    expect(classifyHttp(401, null, { code: 0 }, false, true).kind).toBe('INVALID_CREDENTIAL')
    expect(classifyHttp(401, null, null, false, true).kind).toBe('INVALID_CREDENTIAL')
  })
  it('401 code 0 ailleurs (ex. /quests/@me, token valide) : restriction, pas un token mort', () => {
    expect(classifyHttp(401, null, { message: '401: Unauthorized', code: 0 })).toEqual({ kind: 'RESTRICTED', discordCode: '0' })
  })
  it('401 + autre code : restriction, jamais une mort de token', () => {
    expect(classifyHttp(401, null, { code: 40002 }).kind).toBe('RESTRICTED')
  })
  it('403 Cloudflare (en-tête cf-mitigated) : BLOCKED mitigated', () => {
    expect(classifyHttp(403, h({ 'cf-mitigated': 'challenge' }), null)).toEqual({ kind: 'BLOCKED', mitigated: true, discordCode: null })
  })
  it('403 Cloudflare (page HTML) : BLOCKED mitigated', () => {
    expect(classifyHttp(403, null, null, true)).toMatchObject({ kind: 'BLOCKED', mitigated: true })
  })
  it('403 sans Cloudflare : RESTRICTED', () => {
    expect(classifyHttp(403, null, { code: 50001 })).toEqual({ kind: 'RESTRICTED', discordCode: '50001' })
  })
  it('429 : retry-after en secondes', () => {
    expect(classifyHttp(429, h({ 'retry-after': '7' }), null)).toEqual({ kind: 'RATE_LIMITED', retryAfterMs: 7000 })
  })
  it('429 : retry-after en date HTTP', () => {
    const at = new Date(Date.now() + 12_000).toUTCString()
    const v = classifyHttp(429, h({ 'retry-after': at }), null)
    expect(v.kind).toBe('RATE_LIMITED')
    if (v.kind === 'RATE_LIMITED') expect(v.retryAfterMs).toBeGreaterThan(9_000)
  })
  it('429 sans retry-after : 5 s par défaut', () => {
    expect(classifyHttp(429, null, null)).toEqual({ kind: 'RATE_LIMITED', retryAfterMs: 5000 })
  })
  it('5xx : SERVER', () => {
    expect(classifyHttp(502, null, null)).toEqual({ kind: 'SERVER', status: 502 })
  })
})

describe('parseRetryAfter', () => {
  it('lit secondes, date, et refuse le reste', () => {
    expect(parseRetryAfter('1.5')).toBe(1500)
    expect(parseRetryAfter('n importe quoi')).toBeNull()
    expect(parseRetryAfter(null)).toBeNull()
  })
})

describe('classifyResponse', () => {
  it('lit le code Discord du corps JSON', async () => {
    expect(await classifyResponse(response({ status: 401, body: { message: '401: Unauthorized', code: 40001 } }))).toMatchObject({ kind: 'INVALID_CREDENTIAL' })
  })
  it('reconnaît une page Cloudflare', async () => {
    const v = await classifyResponse(response({ status: 403, text: '<html><title>Just a moment...</title>cloudflare</html>' }))
    expect(v).toMatchObject({ kind: 'BLOCKED', mitigated: true })
  })
})

describe('classifyError', () => {
  const coded = (code: string) => Object.assign(new Error(code), { code })
  it.each(['ENOTFOUND', 'EAI_AGAIN', 'ECONNRESET', 'ECONNREFUSED', 'EPROTO', 'CERT_HAS_EXPIRED', 'UND_ERR_CONNECT_TIMEOUT'])('%s : NETWORK', (code) => {
    expect(classifyError(coded(code)).kind).toBe('NETWORK')
  })
  it('fetch failed avec la cause DNS dedans : NETWORK', () => {
    const err = new TypeError('fetch failed', { cause: coded('ENOTFOUND') })
    expect(classifyError(err)).toEqual({ kind: 'NETWORK', code: 'ENOTFOUND' })
  })
  it('délai dépassé : NETWORK TIMEOUT', () => {
    expect(classifyError(new DOMException('timeout', 'TimeoutError'))).toEqual({ kind: 'NETWORK', code: 'TIMEOUT' })
    expect(classifyError(new DOMException('aborted', 'AbortError'))).toEqual({ kind: 'NETWORK', code: 'TIMEOUT' })
  })
  it('TOKEN_INVALID de la lib : token refusé', () => {
    expect(classifyError(coded('TOKEN_INVALID')).kind).toBe('INVALID_CREDENTIAL')
  })
  it('poignée de main WS refusée 403 : BLOCKED', () => {
    expect(classifyError(new Error('Unexpected server response: 403')).kind).toBe('BLOCKED')
  })
})

describe('transitoire ou non', () => {
  it('429, réseau, 5xx et blocage se réessaient ; un refus non', () => {
    expect(isTransient({ kind: 'RATE_LIMITED', retryAfterMs: 1 })).toBe(true)
    expect(isTransient({ kind: 'NETWORK', code: 'ENOTFOUND' })).toBe(true)
    expect(isTransient({ kind: 'SERVER', status: 500 })).toBe(true)
    expect(isTransient({ kind: 'INVALID_CREDENTIAL', discordCode: '40001' })).toBe(false)
  })
  it('chaque verdict a un texte, sans tiret long', () => {
    for (const v of [
      { kind: 'OK' },
      { kind: 'INVALID_CREDENTIAL', discordCode: null },
      { kind: 'RATE_LIMITED', retryAfterMs: 3000 },
      { kind: 'BLOCKED', mitigated: true, discordCode: null },
      { kind: 'RESTRICTED', discordCode: null },
      { kind: 'NETWORK', code: 'X' },
      { kind: 'SERVER', status: 500 },
      { kind: 'UNKNOWN', status: 418 }
    ] as const) {
      const t = verdictText(v)
      expect(t.length).toBeGreaterThan(0)
      expect(t).not.toContain('\u2014')
    }
  })
})
