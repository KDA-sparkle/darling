import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ipcMain, safeStorage, state } from './mocks/electron'
import { script, tokenInvalid, netDown } from './mocks/selfbot'
import { events, expectNoSecret, resetEvents, response, tok } from './helpers'
import { addEntry, entryUserId, listEntries, markEntry, readToken, removeEntry, revealEntry } from '../../src/main/vault'
import { vaultProblems } from '../../src/main/vaultFile'
import { onHubAuth, pasteToken } from '../../src/main/accountToken'
import { hub } from '../../src/main/selfbot/hub.js'
import { makeConsumer } from '../../src/main/selfbot/consumer'
import { makeMultiConsumer } from '../../src/main/selfbot/multiConsumer'
import Onliner from '../../src/main/modules/onliner/onliner.js'
import { QuestManager } from '../../src/main/modules/questfarm/questManager.js'
import { setupQuestFarm } from '../../src/main/modules/questfarm/index'
import { QF2 } from '../../src/shared/questfarm'
import { translate } from '../../src/shared/i18n'
import { blobSum, fp } from '../../src/main/auth/fingerprint'

vi.mock('../../src/main/discord/clientIdentity', () => ({
  USER_AGENT: 'test',
  LOCALE: 'fr',
  TIMEZONE: 'Europe/Paris',
  resolveClientProps: async () => ({}),
  buildSuperProperties: () => 'x',
  resolveIdentifyProperties: async () => ({ os: 'Windows' })
}))
vi.mock('../../src/main/logging', () => {
  const f = (): void => undefined
  return { moduleLog: () => ({ info: f, warn: f, error: f, debug: f, write: f }), log: {}, logStep: f }
})
vi.mock('../../src/main/modules/notifications', () => ({ notifyLog: () => undefined }))

const dir = join(state.userData, 'data')
const file = join(dir, 'vault.json')
type Raw = Record<string, unknown> & { id: string; enc: string }
const list = (): Raw[] => JSON.parse(readFileSync(file, 'utf8')) as Raw[]
const raw = (id: string): Raw => list().find((e) => e.id === id)!
const edit = (id: string, fn: (e: Raw) => void): void => {
  const all = list()
  fn(all.find((e) => e.id === id)!)
  writeFileSync(file, JSON.stringify(all))
}
const sealed = (v: string): string => safeStorage.encryptString(v).toString('base64')
const add = (token: string): string => addEntry('a', token).at(-1)!.id
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const settle = async <T>(p: Promise<T>, ms = 50): Promise<T> => {
  await wait(ms)
  return p
}
const idOf = (n: number): string => '7000000000000000' + String(n).padStart(2, '0')
const mfa = (tail: string): string => 'mfa.' + tail.repeat(40)
const me = (id: string) => response({ status: 200, body: { id, username: 'u' } })
const stubMe = (reply: () => Response | Promise<Response>) => vi.stubGlobal('fetch', async () => reply())

beforeEach(() => {
  rmSync(dir, { recursive: true, force: true })
  resetEvents()
  state.encryption = true
  script.outcome.clear()
  script.logins.length = 0
  script.hang.clear()
  hub.setRefresher(null)
  hub.setTokenSource(null)
  vi.useFakeTimers()
})
afterEach(() => {
  hub.disconnectAll()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const single = (account: string) => {
  const clients: unknown[] = []
  const seen: unknown[][] = []
  const c = makeConsumer({
    id: 'one',
    nameKey: 'one',
    driver: { useClient: (x) => void clients.push(x), dropClient() {} },
    getAccountId: () => account,
    setAccountId() {},
    onStatus: (...a) => void seen.push(a)
  })
  return { c, clients, seen }
}

const many = () => {
  const clients: unknown[] = []
  const actives: boolean[] = []
  const m = makeMultiConsumer({
    id: 'multi',
    nameKey: 'multi',
    store: { getCurrentAccountId: () => null, setCurrentAccountId() {}, setEnabled() {}, getEnabled: () => true, accountIds: () => [] } as never,
    createDriver: () => ({ useClient: (x: unknown) => void clients.push(x), dropClient() {} }),
    onActiveChange: (_id, _d, on) => void actives.push(on)
  })
  return { m, clients, actives }
}

describe('réseau coupé au démarrage d’un module', () => {
  it('module simple : reste inscrit, se connecte au retour du réseau', async () => {
    const t = tok(idOf(1))
    const id = add(t)
    script.outcome.set(t, netDown())
    const { c, clients, seen } = single(id)
    await settle(c.connect())
    expect(c.isActive()).toBe(true)
    expect(seen.at(-1)?.[2]).toMatch(/Nouvel essai/)
    script.outcome.delete(t)
    await wait(31_000)
    expect(clients).toHaveLength(1)
    expect(seen.at(-1)?.[0]).toBe('online')
    c.dispose()
  })

  it('module simple : l’arrêt annule l’essai prévu', async () => {
    const t = tok(idOf(2))
    const id = add(t)
    script.outcome.set(t, netDown())
    const { c } = single(id)
    await settle(c.connect())
    c.disconnect()
    await wait(15 * 60_000)
    expect(script.logins).toHaveLength(1)
    c.dispose()
  })

  it('multi-comptes : connecté et activé une seule fois au nouvel essai', async () => {
    const t = tok(idOf(3))
    const id = add(t)
    script.outcome.set(t, netDown())
    const { m, clients, actives } = many()
    await settle(m.setEnabledFor(id, true))
    expect(m.statusFor(id).error).toMatch(/Nouvel essai/)
    script.outcome.delete(t)
    await wait(31_000)
    expect(clients).toHaveLength(1)
    expect(actives).toEqual([true])
    expect(m.statusFor(id).link).toBe('online')
    m.dispose()
  })

  it('multi-comptes : essais épuisés, login lâché et cause gardée', async () => {
    const t = tok(idOf(4))
    const id = add(t)
    script.outcome.set(t, netDown())
    const { m } = many()
    await settle(m.setEnabledFor(id, true))
    await wait(15 * 60_000)
    expect(script.logins).toHaveLength(4)
    expect(hub.statusOf(id).link).toBe('offline')
    expect(m.statusFor(id).link).toBe('error')
    expect(m.statusFor(id).error).toMatch(/réseau/i)
    m.dispose()
  })

  it('onliner : garde le compte, puis en ligne ; l’arrêt annule', async () => {
    const t = tok(idOf(5))
    const id = add(t)
    script.outcome.set(t, netDown())
    const o = new Onliner()
    await settle(o.connect(id, t, null))
    expect(o.list()).toHaveLength(1)
    script.outcome.delete(t)
    await wait(31_000)
    expect(o.list()[0].link).toBe('online')
    o.disconnect(id)
    script.outcome.set(t, netDown())
    await settle(o.connect(id, t, null))
    const before = script.logins.length
    o.disconnect(id)
    await wait(15 * 60_000)
    expect(script.logins).toHaveLength(before)
  })

  it('le nouvel essai prend le token enregistré à ce moment-là', async () => {
    const t = tok(idOf(6), 'A')
    const next = tok(idOf(6), 'B')
    const id = add(t)
    script.outcome.set(t, netDown())
    hub.setTokenSource(() => next)
    await settle(hub.acquire(id, 'm', t))
    await wait(31_000)
    expect(script.logins).toEqual([t, next])
  })
})

describe('échec passager pendant le renouvellement', () => {
  const limited = { token: null, error: 'RATE_LIMITED', verdict: { kind: 'RATE_LIMITED' as const, retryAfterMs: 90_000 } }

  it('pas de révocation, délai de Discord respecté, puis renouvelé', async () => {
    const dead = tok(idOf(7), 'D')
    const fresh = tok(idOf(7), 'F')
    const id = add(dead)
    script.outcome.set(dead, tokenInvalid())
    let ok = false
    let asked = 0
    hub.setRefresher(async () => {
      asked++
      return ok ? { token: fresh } : limited
    })
    const outcomes: string[] = []
    const on = (e: { outcome: string }) => void outcomes.push(e.outcome)
    hub.on('auth', on)
    const r = await settle(hub.acquire(id, 'm1', dead))
    expect(r.retrying).toBe(true)
    expect(outcomes).toEqual(['fail'])
    const again = await settle(hub.acquire(id, 'm2', dead))
    expect(again.retrying).toBe(true)
    await wait(80_000)
    expect(script.logins).toHaveLength(1)
    expect(asked).toBe(1)
    ok = true
    await wait(20_000)
    expect(hub.statusOf(id).link).toBe('online')
    expect(asked).toBe(2)
    hub.off('auth', on)
  })

  it.each(['NETWORK', 'SERVER', 'BLOCKED', 'load-failed'])('session tuée, renouvellement %s : essai prévu, rien de révoqué', async (error) => {
    const t = tok(idOf(8))
    const id = add(t)
    await settle(hub.acquire(id, 'm', t))
    hub.setRefresher(async () => ({ token: null, error }))
    const outcomes: string[] = []
    const on = (e: { outcome: string }) => void outcomes.push(e.outcome)
    hub.on('auth', on)
    script.clients.at(-1)!.emit('invalidated')
    await wait(10)
    expect(outcomes).toEqual(['fail'])
    expect(hub.retryPending(id)).toBe(true)
    hub.off('auth', on)
  })
})

describe('Quest Farm : messages', () => {
  const handlers = new Map<string, (...a: unknown[]) => unknown>()
  const connect = async (reply: () => Response) => {
    vi.spyOn(ipcMain, 'handle').mockImplementation(((n: string, f: (...a: unknown[]) => unknown) => void handlers.set(n, f)) as never)
    ;(ipcMain as unknown as { removeHandler: () => void }).removeHandler = () => undefined
    stubMe(reply)
    setupQuestFarm(() => null)
    const t = tok(idOf(9))
    const p = handlers.get(QF2.useToken)!({}, { token: t }) as Promise<{ ok: boolean; error?: string }>
    const r = await settle(p, 60_000)
    const logs = (handlers.get(QF2.getState)!() as { logs: { msg: string }[] }).logs.map((l) => l.msg).join(' ')
    expect(logs).not.toContain(t.slice(-4))
    return r
  }
  it.each([
    ['403 Cloudflare', () => new Response('<title>Just a moment...</title>', { status: 403 }), /Cloudflare/],
    ['429', () => response({ status: 429, body: { retry_after: 1 } }), /limite/],
    ['503', () => response({ status: 503 }), /Panne/],
    ['coupure', (): Response => { throw netDown() }, /réseau/i],
    ['401', () => response({ status: 401, body: { code: 0 } }), /^Invalid token$/]
  ])('%s', async (_n, reply, expected) => {
    expect((await connect(reply)).error).toMatch(expected)
  })

  it.each([
    [200, true],
    [401, false],
    [503, false]
  ])('401 sur les quêtes, /users/@me %i : « token valide » = %s', async (status, said) => {
    let checks = 0
    vi.stubGlobal('fetch', async (url: string) => {
      if (!url.endsWith('/users/@me')) return response({ status: 401, body: { code: 0 } })
      checks++
      return status === 200 ? me(idOf(9)) : response({ status, body: { code: 0 } })
    })
    const m = new QuestManager(tok(idOf(9)))
    const msgs: string[] = []
    m.on('log', (l: { msg: string }) => msgs.push(l.msg))
    await settle(m.fetchQuests(), 60_000)
    expect(msgs.join(' ').includes('le token est valide')).toBe(said)
    if (status !== 503) expect(checks).toBe(1)
  })
})

describe('contrôle du compte', () => {
  it('token collé d’un autre compte : refusé, l’ancien gardé', async () => {
    const t = tok(idOf(10))
    const other = tok(idOf(11))
    const id = add(t)
    stubMe(() => me(idOf(11)))
    await expect(pasteToken(id, other)).rejects.toThrow('account-mismatch')
    expect(revealEntry(id)).toBe(t)
    expectNoSecret([t, other])
  })

  it('ancien token mfa : l’identifiant noté à la connexion est comparé', async () => {
    const id = add(mfa('a'))
    expect(entryUserId(id)).toBeNull()
    markEntry(id, 'ok', null, { id: idOf(12), fp: fp(mfa('a')) })
    expect(entryUserId(id)).toBe(idOf(12))
    stubMe(() => me(idOf(13)))
    await expect(pasteToken(id, mfa('b'))).rejects.toThrow('account-mismatch')
    edit(id, (e) => (e.enc = Buffer.from('abîmé').toString('base64')))
    expect(entryUserId(id)).toBe(idOf(12))
    stubMe(() => me(idOf(12)))
    await pasteToken(id, mfa('c'))
    expect(revealEntry(id)).toBe(mfa('c'))
    expect(raw(id).userId).toBe(idOf(12))
  })

  it('Discord injoignable : enregistré ; l’autre compte lisible dans le token reste refusé', async () => {
    const id = add(tok(idOf(14), 'A'))
    stubMe(() => { throw netDown() })
    await pasteToken(id, tok(idOf(14), 'B'))
    expect(revealEntry(id)).toBe(tok(idOf(14), 'B'))
    await expect(pasteToken(id, tok(idOf(15)))).rejects.toThrow('account-mismatch')
  })

  it('entrée ancienne sans identifiant : jamais bloquée', async () => {
    const id = add(mfa('d'))
    edit(id, (e) => {
      for (const k of ['sum', 'storedFp', 'userId', 'userFp']) delete e[k]
    })
    stubMe(() => me(idOf(16)))
    await pasteToken(id, tok(idOf(16)))
    expect(revealEntry(id)).toBe(tok(idOf(16)))
  })

  it('entrée modifiée par la 1.120.1 ou la 1.121.1 : l’ancien identifiant est ignoré', async () => {
    const a = add(tok(idOf(17)))
    edit(a, (e) => (e.enc = sealed(mfa('e'))))
    expect(entryUserId(a)).toBeNull()
    const b = add(tok(idOf(18)))
    edit(b, (e) => Object.assign(e, { enc: sealed(mfa('f')), sum: blobSum(sealed(mfa('f'))), storedFp: fp(mfa('f')) }))
    expect(entryUserId(b)).toBeNull()
    stubMe(() => me(idOf(19)))
    await pasteToken(a, mfa('g'))
    await pasteToken(b, mfa('g'))
    expect(entryUserId(a)).toBe(idOf(19))
  })
})

describe('petits points', () => {
  it('limite de 10 minutes : un échec répété n’est pas réécrit, un succès après refus passe', () => {
    const id = add(tok(idOf(20)))
    const failAt = () => raw(id).lastFailAt as number
    onHubAuth({ accountId: id, outcome: 'fail' })
    const first = failAt()
    vi.advanceTimersByTime(9 * 60_000)
    onHubAuth({ accountId: id, outcome: 'fail' })
    expect(failAt()).toBe(first)
    vi.advanceTimersByTime(2 * 60_000)
    onHubAuth({ accountId: id, outcome: 'fail' })
    expect(failAt()).toBeGreaterThan(first)
    onHubAuth({ accountId: id, outcome: 'ok' })
    onHubAuth({ accountId: id, outcome: 'revoked' })
    onHubAuth({ accountId: id, outcome: 'ok' })
    expect(listEntries()[0].revoked).toBe(false)
  })

  it('réparation sur disque plein : aucune alerte d’écriture', () => {
    const id = add(tok(idOf(21), 'A'))
    edit(id, (e) => (e.enc = sealed(tok(idOf(21), 'B'))))
    mkdirSync(`${file}.${process.pid}.tmp`)
    const before = vaultProblems().filter((p) => p.kind === 'write').length
    expect(readToken(id).ok).toBe(true)
    expect(readToken(id).ok).toBe(true)
    expect(vaultProblems().filter((p) => p.kind === 'write')).toHaveLength(before)
  })

  it('codes du renouvellement traduits en FR et en EN', () => {
    for (const k of ['noSession', 'sessionMismatch', 'otherAccount', 'network', 'server', 'rateLimited', 'blocked', 'restricted', 'refresh']) {
      for (const lang of ['fr', 'en'] as const) expect(translate(lang, 'tok.err.' + k)).not.toBe('tok.err.' + k)
    }
  })
})

describe('suites de la relecture', () => {
  it.each([
    ['coupure', netDown(), /timeout/],
    ['403 Cloudflare', new Error('Unexpected server response: 403'), /403/]
  ])('login() sans réponse (%s) : essai prévu, tentative précédente arrêtée', async (_n, err, said) => {
    const t = tok(idOf(30))
    const id = add(t)
    script.hang.set(t, err)
    const p = hub.acquire(id, 'm', t)
    const r = await settle(p, 76_000)
    const first = script.clients.at(-1)!
    expect(r.retrying).toBe(true)
    expect(r.error).toMatch(said)
    expect(first.destroyed).toBe(true)
    await expect(first.ws.createShards()).resolves.toBe(false)
    expect(script.logins).toHaveLength(1)
    script.hang.clear()
    await wait(31_000)
    expect(hub.statusOf(id).link).toBe('online')
    expect(script.logins).toHaveLength(2)
  })

  it('compte supprimé pendant l’attente ou le login : plus aucun essai', async () => {
    const t = tok(idOf(31))
    for (const hang of [false, true]) {
      const id = add(t)
      script.outcome.set(t, netDown())
      if (hang) script.hang.set(t, netDown())
      hub.setTokenSource(() => null)
      const p = hub.acquire(id, 'm', t)
      await wait(50)
      removeEntry(id)
      await settle(p)
      const before = script.logins.length
      await wait(15 * 60_000)
      expect(script.logins).toHaveLength(before)
      expect(hub.statusOf(id).link).toBe('offline')
      if (hang) expect(script.clients.at(-1)!.destroyed).toBe(true)
    }
  })

  it('délai de Discord gardé quand le seul module est coupé puis rallumé', async () => {
    const t = tok(idOf(32))
    const id = add(t)
    script.outcome.set(t, Object.assign(new Error('limite'), { name: 'RateLimitError', timeout: 300_000 }))
    await settle(hub.acquire(id, 'm', t))
    hub.release(id, 'm')
    const again = await settle(hub.acquire(id, 'm', t))
    expect(again.retrying).toBe(true)
    await wait(290_000)
    expect(script.logins).toHaveLength(1)
    script.outcome.delete(t)
    await wait(20_000)
    expect(hub.statusOf(id).link).toBe('online')
    hub.release(id, 'm')
    await settle(hub.acquire(id, 'm', t))
    expect(script.logins).toHaveLength(3)
  })

  it('Quest Farm et Onliner : ni profil ni début de token au journal', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      url.endsWith('/users/@me')
        ? response({ status: 200, body: { id: idOf(33), email: 'factice@example.test' } })
        : response({ status: 401, body: { code: 0 } })
    )
    const m = new QuestManager(tok(idOf(33)))
    const msgs: string[] = []
    m.on('log', (l: { msg: string }) => msgs.push(l.msg))
    await settle(m.fetchQuests(), 60_000)
    await settle(m.ensureUserId(), 60_000)
    expect(msgs.join(' ')).not.toContain('factice@')
    const t = tok(idOf(34))
    const id = add(t)
    script.outcome.set(t, tokenInvalid())
    const o = new Onliner()
    const texts: string[] = []
    o.on('log', (l: { text: string }) => texts.push(l.text))
    await settle(o.connect(id, t, null))
    expect(texts.join(' ')).toContain('compte ' + id.slice(0, 8))
    expect(texts.join(' ')).not.toContain(t.slice(0, 12))
  })

  it('token collé refusé par Discord : l’ancien est gardé', async () => {
    const t = tok(idOf(35), 'A')
    const id = add(t)
    stubMe(() => response({ status: 401, body: { code: 0 } }))
    await expect(pasteToken(id, tok(idOf(35), 'B'))).rejects.toThrow('invalid-token')
    expect(revealEntry(id)).toBe(t)
    for (const lang of ['fr', 'en'] as const) expect(translate(lang, 'tok.err.tokenRefused')).not.toBe('tok.err.tokenRefused')
  })
})
