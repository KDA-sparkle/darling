import { state } from './mocks/electron'
import { identify, refreshViaSession, scanTokens, sniffAuth, type IdentifyResult } from '../../src/main/token-login'
import { events, expectNoSecret, resetEvents, response, tok } from './helpers'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
  state.onLoad = null
  state.cookies = []
})
beforeEach(resetEvents)

const mockFetch = (fn: (url: string, init?: RequestInit) => Response | Promise<Response>) => {
  const calls: RequestInit[] = []
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push(init ?? {})
    return fn(url, init)
  }) as typeof fetch
  return calls
}
const me = (id = '123456789012345678') => response({ status: 200, body: { id, username: 'test', avatar: null } })

describe('identify', () => {
  it('OK : renvoie le compte, avec User-Agent et délai', async () => {
    const t = tok()
    const calls = mockFetch(() => me())
    const r = await identify(t)
    expect(r.verdict.kind).toBe('OK')
    expect(r.user?.userId).toBe('123456789012345678')
    const headers = calls[0].headers as Record<string, string>
    expect(headers['User-Agent']).toBeTruthy()
    expect(calls[0].signal).toBeInstanceOf(AbortSignal)
  })
  it.each([
    [{ status: 401, body: { code: 40001 } }, 'INVALID_CREDENTIAL'],
    [{ status: 401, body: { message: '401: Unauthorized', code: 0 } }, 'INVALID_CREDENTIAL'],
    [{ status: 401, body: { code: 40002 } }, 'RESTRICTED'],
    [{ status: 403, headers: { 'cf-mitigated': 'challenge' } }, 'BLOCKED'],
    [{ status: 403, body: { code: 50001 } }, 'RESTRICTED'],
    [{ status: 429, headers: { 'retry-after': '3' } }, 'RATE_LIMITED'],
    [{ status: 503 }, 'SERVER']
  ] as const)('%j : %s, chacun avec son propre verdict dans le journal', async (init, kind) => {
    const t = tok()
    mockFetch(() => response(init as never))
    const r = await identify(t)
    expect(r.verdict.kind).toBe(kind)
    expect(r.user).toBeNull()
    const ev = events().find((e) => e.operation === 'identify')
    expect(ev?.verdict).toBe(kind)
    expect(ev?.status).toBe(init.status)
    expectNoSecret([t])
  })
  it('429 : retryAfterMs remonté', async () => {
    mockFetch(() => response({ status: 429, headers: { 'retry-after': '3' } }))
    expect((await identify(tok())).retryAfterMs).toBe(3000)
  })
  it.each([
    ['DNS', Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('x'), { code: 'ENOTFOUND' }) })],
    ['TLS', Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('x'), { code: 'CERT_HAS_EXPIRED' }) })],
    ['délai', new DOMException('t', 'TimeoutError')]
  ])('%s : NETWORK, statut null', async (_n, err) => {
    mockFetch(() => {
      throw err
    })
    const r = await identify(tok())
    expect(r.verdict.kind).toBe('NETWORK')
    expect(r.status).toBeNull()
  })
})

describe('scanTokens (recherche locale)', () => {
  const ok = (t: string): IdentifyResult => ({ verdict: { kind: 'OK' }, status: 200, discordCode: null, retryAfterMs: null, user: { token: t, username: 'u', userId: '1', avatar: null } })
  const bad = (kind: 'INVALID_CREDENTIAL' | 'NETWORK' | 'RATE_LIMITED'): IdentifyResult => ({
    verdict: kind === 'INVALID_CREDENTIAL' ? { kind, discordCode: '40001' } : kind === 'NETWORK' ? { kind, code: 'ENOTFOUND' } : { kind, retryAfterMs: 5000 },
    status: null,
    discordCode: null,
    retryAfterMs: null,
    user: null
  })
  const raw = (...ts: string[]) => ts.map((token) => ({ token, origin: 'test' }))

  it('dédoublonne et garde les valides', async () => {
    const r = await scanTokens(raw('a', 'a', 'b'), async (t) => ok(t), 0)
    expect(r).toMatchObject({ ok: true })
    if (r.ok) expect(r.users.map((u) => u.token)).toEqual(['a', 'b'])
  })
  it('s’arrête au premier 429 et renvoie ce qui est déjà vérifié', async () => {
    const seen: string[] = []
    const r = await scanTokens(raw('a', 'b', 'c'), async (t) => {
      seen.push(t)
      return t === 'b' ? bad('RATE_LIMITED') : ok(t)
    }, 0)
    expect(seen).toEqual(['a', 'b'])
    expect(r).toEqual({ ok: true, users: [expect.objectContaining({ token: 'a' })], truncated: true })
  })
  it('attend entre deux vérifications', async () => {
    const at: number[] = []
    await scanTokens(raw('a', 'b'), async (t) => {
      at.push(Date.now())
      return ok(t)
    }, 250)
    expect(at[1] - at[0]).toBeGreaterThanOrEqual(240)
  })
  it('réseau coupé : jamais « token invalide »', async () => {
    const r = await scanTokens(raw('a'), async () => bad('NETWORK'), 0)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).not.toBe('no-valid-token')
  })
  it('tous refusés : no-valid-token', async () => {
    expect(await scanTokens(raw('a'), async () => bad('INVALID_CREDENTIAL'), 0)).toEqual({ ok: false, error: 'no-valid-token' })
  })
})

describe('sniffAuth (un listener par partition, plusieurs observateurs)', () => {
  it('deux observateurs voient le même token ; le listener est posé une fois', async () => {
    const { session } = await import('./mocks/electron')
    const p = 'persist:acct-00000000-0000-0000-0000-00000000aaaa'
    const got: string[] = []
    const stopA = sniffAuth(p, (a) => got.push('A:' + a))
    const stopB = sniffAuth(p, (a) => got.push('B:' + a))
    const s = session.fromPartition(p)
    const t = tok()
    s.emit(t)
    s.emit('Bot abc.def.ghi')
    expect(got).toEqual(['A:' + t, 'B:' + t])
    expect(s.registrations).toBe(1)
    stopA()
    s.emit(t)
    expect(got).toHaveLength(3)
    stopB()
  })
})

describe('refreshViaSession', () => {
  const part = (n: string) => `persist:acct-00000000-0000-0000-0000-${n.padStart(12, '0')}`

  it('deux rafraîchissements simultanés : une seule fenêtre, les deux ont le token', async () => {
    const t = tok()
    state.onLoad = (_p, emit) => emit(t)
    state.cookies = [{ name: 'cf_clearance', value: 'cfv' }]
    mockFetch(() => me())
    const before = state.windowsOpened
    const [a, b] = await Promise.all([refreshViaSession(part('1'), null), refreshViaSession(part('1'), null)])
    expect(state.windowsOpened - before).toBe(1)
    expect(a).toMatchObject({ ok: true, token: t, hasCf: true })
    expect(b).toBe(a)
    expectNoSecret([t, 'cfv'])
  })
  it('deux comptes en même temps : chacun sa fenêtre, chacun son token', async () => {
    const t1 = tok('111111111111111111')
    const t2 = tok('222222222222222222')
    state.onLoad = (p, emit) => emit(p.endsWith('2') ? t2 : t1)
    mockFetch((_u, init) => me((init?.headers as Record<string, string>).Authorization === t2 ? '222222222222222222' : '111111111111111111'))
    const before = state.windowsOpened
    const [a, b] = await Promise.all([refreshViaSession(part('11'), null), refreshViaSession(part('12'), null)])
    expect(state.windowsOpened - before).toBe(2)
    expect(a).toMatchObject({ ok: true, token: t1 })
    expect(b).toMatchObject({ ok: true, token: t2 })
  })
  it('le token capté est vérifié : un refus de Discord n’est pas renvoyé', async () => {
    state.onLoad = (_p, emit) => emit(tok())
    mockFetch(() => response({ status: 401, body: { code: 40001 } }))
    expect(await refreshViaSession(part('3'), null)).toMatchObject({ ok: false, error: 'INVALID_CREDENTIAL' })
  })
  it('token d’un autre compte : refusé', async () => {
    state.onLoad = (_p, emit) => emit(tok('999999999999999999'))
    mockFetch(() => me('999999999999999999'))
    expect(await refreshViaSession(part('4'), null, '123456789012345678')).toEqual({ ok: false, error: 'account-mismatch' })
  })
  it('sans cf_clearance : le dit dans le journal (mitigated: false)', async () => {
    state.onLoad = (_p, emit) => emit(tok())
    state.cookies = [{ name: '__dcfduid', value: 'd' }]
    mockFetch(() => me())
    const r = await refreshViaSession(part('5'), null)
    expect(r).toMatchObject({ ok: true, hasCf: false })
    expect(events().some((e) => e.recoveryResult === 'no-clearance')).toBe(true)
  })
  it('pas de partition : no-session, aucune fenêtre', async () => {
    const before = state.windowsOpened
    expect(await refreshViaSession('', null)).toEqual({ ok: false, error: 'no-session' })
    expect(state.windowsOpened).toBe(before)
  })
})
