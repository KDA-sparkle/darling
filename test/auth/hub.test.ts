import { script, tokenInvalid, cf403, netDown, type Client } from './mocks/selfbot'
import { hub } from '../../src/main/selfbot/hub.js'
import { events, expectNoSecret, resetEvents, tok } from './helpers'

vi.mock('../../src/main/discord/clientIdentity', () => ({ resolveIdentifyProperties: async () => ({ os: 'Windows' }) }))

let n = 0
const acct = () => `acct-${++n}`
const lastClient = (): Client => script.clients[script.clients.length - 1]
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms))

beforeEach(() => {
  resetEvents()
  script.outcome.clear()
  script.logins.length = 0
  hub.setRefresher(null)
})
afterEach(() => hub.disconnectAll())

describe('hub : connexion et rafraîchissement', () => {
  it('connexion OK, événement ok', async () => {
    const a = acct()
    const r = await hub.acquire(a, 'm1', tok())
    expect(r.ok).toBe(true)
    expect(hub.statusOf(a).link).toBe('online')
  })

  it('token mort : un seul appel au rafraîchisseur, puis reconnexion avec le neuf', async () => {
    const a = acct()
    const dead = tok('400000000000000001', 'D')
    const fresh = tok('400000000000000001', 'F')
    script.outcome.set(dead, tokenInvalid())
    const asks: string[] = []
    hub.setRefresher(async (id) => {
      asks.push(id)
      return { token: fresh }
    })
    const [r1, r2] = await Promise.all([hub.acquire(a, 'm1', dead), hub.acquire(a, 'm2', dead)])
    expect(r1.ok && r2.ok).toBe(true)
    expect(asks).toEqual([a])
    expect(script.logins).toEqual([dead, fresh])
    expectNoSecret([dead, fresh])
  })

  it('le rafraîchisseur rend le même token : pas de boucle, erreur claire', async () => {
    const a = acct()
    const t = tok('400000000000000002')
    script.outcome.set(t, tokenInvalid())
    hub.setRefresher(async () => ({ token: t }))
    const r = await hub.acquire(a, 'm1', t)
    expect(r.ok).toBe(false)
    expect(script.logins).toEqual([t])
    expect(hub.statusOf(a).error).toMatch(/Session expirée/)
  })

  it('la cause de l’échec du rafraîchissement est gardée', async () => {
    const a = acct()
    const t = tok('400000000000000003')
    script.outcome.set(t, tokenInvalid())
    hub.setRefresher(async () => ({ token: null, error: 'NETWORK' }))
    await hub.acquire(a, 'm1', t)
    expect(hub.statusOf(a).error).toContain('réseau')
  })

  it('403 Cloudflare et réseau coupé : jamais de reconnexion du compte (pas de rafraîchissement)', async () => {
    for (const err of [cf403(), netDown()]) {
      const a = acct()
      const t = tok('400000000000000004', a)
      script.outcome.set(t, err)
      let asked = 0
      hub.setRefresher(async () => {
        asked++
        return { token: tok() }
      })
      const r = await hub.acquire(a, 'm1', t)
      expect(r.ok).toBe(false)
      expect(asked).toBe(0)
      expect(hub.statusOf(a).error).toMatch(/Nouvel essai/)
      hub.release(a, 'm1')
    }
  })
})

describe('hub : session tuée en cours de route', () => {
  it('même token rendu : pas de reconnexion', async () => {
    const a = acct()
    const t = tok('400000000000000005')
    await hub.acquire(a, 'm1', t)
    hub.setRefresher(async () => ({ token: t }))
    const before = script.logins.length
    lastClient().emit('invalidated')
    await tick()
    expect(script.logins.length).toBe(before)
    expect(hub.statusOf(a).link).toBe('error')
  })

  it('le compteur de reconnexions survit à un module coupé puis rallumé', async () => {
    const a = acct()
    let i = 0
    hub.setRefresher(async () => ({ token: tok('400000000000000006', String.fromCharCode(66 + i++)) }))
    await hub.acquire(a, 'm1', tok('400000000000000006', 'A'))
    let heals = 0
    for (let round = 0; round < 8; round++) {
      const before = script.logins.length
      lastClient().emit('invalidated')
      await tick(40)
      if (script.logins.length > before) heals++
      if (round === 1) {
        // module coupé puis rallumé : la connexion est détruite et recréée
        hub.release(a, 'm1')
        await hub.acquire(a, 'm1', tok('400000000000000006', 'Z'))
      }
    }
    expect(heals).toBeLessThan(8)
    expect(hub.statusOf(a).error).toMatch(/suspendue/)
  })

  it('déconnexion pendant le rafraîchissement : rien n’est relancé', async () => {
    const a = acct()
    await hub.acquire(a, 'm1', tok('400000000000000007', 'A'))
    let release!: () => void
    hub.setRefresher(
      () =>
        new Promise((res) => {
          release = () => res({ token: tok('400000000000000007', 'B') })
        })
    )
    lastClient().emit('invalidated')
    await tick()
    hub.release(a, 'm1')
    const before = script.logins.length
    release()
    await tick()
    expect(script.logins.length).toBe(before)
    expect(hub.statusOf(a).link).toBe('offline')
  })

  it('chaque échec est un événement avec corr et verdict', async () => {
    const a = acct()
    const t = tok('400000000000000008')
    script.outcome.set(t, tokenInvalid())
    await hub.acquire(a, 'm1', t)
    const ev = events().filter((e) => e.component === 'hub')
    expect(ev.length).toBeGreaterThan(0)
    for (const e of ev) {
      expect(e.corr).toMatch(/^[0-9a-f-]{36}$/)
      expect(e.verdict).toBeTruthy()
    }
  })
})
