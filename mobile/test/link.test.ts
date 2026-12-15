import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeHost } from '../dev/fakeHost'
import { ACK_TIMEOUT_MS, LinkClient, newCounters, POLL_MS, splitPlain, type Counters, type LinkView } from '../src/link/client'
import { importKey, open, seal } from '../src/link/crypto'
import { parsePairing } from '../src/link/pairing'
import { open as hostOpen, seal as hostSeal } from '../../src/main/modules/link/crypto'

let host: FakeHost
let view: LinkView
let saved: Counters
const clients: LinkClient[] = []
const make = (counters: Counters = newCounters()): LinkClient => {
  saved = counters
  const c = new LinkClient(host.pairing, {
    http: (...a) => host.http(...a),
    counters,
    saveCounters: async (x) => void (saved = x),
    onView: (v) => void (view = v)
  })
  clients.push(c)
  return c
}
const run = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)
const realTimeout = globalThis.setTimeout
/**
 * WebCrypto settles outside the fake clock: give it real time before each fake
 * step, so a slow machine cannot run the fake clock past a timeout first.
 */
const until = async (ok: () => boolean, step = 100): Promise<void> => {
  for (let i = 0; i < 400 && !ok(); i++) {
    await new Promise((r) => realTimeout(r, 4))
    if (!ok()) await run(step)
  }
  expect(ok()).toBe(true)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  host = new FakeHost()
})
afterEach(() => {
  clients.splice(0).forEach((c) => c.pause())
  vi.useRealTimers()
})

describe('crypto matches the desktop', () => {
  const head = { v: 1, from: 'remote' as const, seq: 42, mid: 'm', part: 0, parts: 2 }
  it('both ways', async () => {
    const k = await importKey(host.pairing.key)
    expect(hostOpen(host.pairing.key, await seal(k, 'é♡ phone', head))).toBe('é♡ phone')
    expect(await open(k, hostSeal(host.pairing.key, 'é♡ pc', { v: 1, from: 'host', seq: 7 }))).toBe('é♡ pc')
  })
  it('rejects an altered seq', async () => {
    const k = await importKey(host.pairing.key)
    await expect(open(k, { ...hostSeal(host.pairing.key, 'x', { v: 1, from: 'host', seq: 7 }), seq: 8 })).rejects.toThrow()
  })
})

describe('pairing', () => {
  const enc = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64')
  it('accepts the payload, even wrapped', () => {
    const r = parsePairing(` ${host.payload.slice(0, 50)}\n${host.payload.slice(50)} `)
    expect(r).toEqual({ ok: true, pairing: host.pairing })
  })
  it('rejects garbage, unsafe ids, short keys and other versions', () => {
    for (const bad of ['', 'hello', enc(null), enc({}), enc({ ...host.pairing, webhookId: '1/../x' }), enc({ ...host.pairing, webhookToken: 'a/b' }), enc({ ...host.pairing, key: 'AAAA' })])
      expect(parsePairing(bad)).toEqual({ ok: false, error: 'format' })
    expect(parsePairing(enc({ ...host.pairing, v: 2 }))).toEqual({ ok: false, error: 'version' })
  })
})

it('splits without breaking characters', () => {
  const s = 'a♡😀'.repeat(900)
  const parts = splitPlain(s)
  expect(parts.length).toBeGreaterThan(1)
  expect(parts.join('')).toBe(s)
  expect(parts.every((p) => Buffer.from(p).toString() === p && Buffer.byteLength(p) <= 1000)).toBe(true)
})

describe('client', () => {
  it('says hello and goes online', async () => {
    void make().resume()
    await until(() => view.status === 'online')
    expect(view.snapshot?.bots[0].label).toBe('Gardien')
    expect(host.seen[0].t).toBe('hello')
    await run(10000)
    await until(() => host.messages.size === 2) // the hello was cleaned up
  })

  it('reads a large state from an attachment', async () => {
    host.snapshot.bots = Array.from({ length: 60 }, (_, i) => ({ id: String(i), label: `Bot ${i}`, link: 'live', guildCount: i, enabled: true }))
    void make().resume()
    await until(() => view.snapshot?.bots.length === 60)
    expect(host.attachments).toBeGreaterThan(0)
  })

  it('shows an old state but reports the PC offline when it is off', async () => {
    host.publish()
    void make().resume()
    await until(() => view.status === 'online')
    await until(() => saved.stateSeq === host.lastSeq && host.seen.length > 0, POLL_MS)
    host.on = false
    await until(() => saved.stateSeq === host.lastSeq, POLL_MS)
    clients[0].pause()
    void make(saved).resume()
    await until(() => view.snapshot !== null)
    expect(view.status).toBe('connecting')
    await until(() => view.status === 'offline', POLL_MS)
    expect(view.snapshot?.bots.length).toBe(2)
    host.on = true
    host.publish()
    await until(() => view.status === 'online', POLL_MS)
  })

  it('toggles a feature, gets the ack and cleans up', async () => {
    const c = make()
    void c.resume()
    await until(() => view.status === 'online')
    let res: unknown
    void c.setFeature('tickets', true).then((r) => (res = r))
    const tickets = (): boolean | undefined => view.snapshot?.features.find((f) => f.id === 'tickets')?.enabled
    expect(tickets()).toBe(true) // immediate feedback
    expect(view.busy).toEqual(['tickets'])
    await until(() => res !== undefined, 100)
    expect(res).toEqual({ ok: true })
    await run(POLL_MS)
    await until(() => view.busy.length === 0)
    expect(tickets()).toBe(true)
    expect(host.snapshot.features[1].enabled).toBe(true)
    await run(10000)
    await until(() => host.messages.size === 2)
  })

  it('handles two quick commands', async () => {
    const c = make()
    void c.resume()
    await until(() => view.status === 'online')
    const res: unknown[] = []
    void c.setFeature('tickets', true).then((r) => res.push(r))
    void c.setFeature('greeter', false).then((r) => res.push(r))
    await until(() => res.length === 2, 100)
    expect(res).toEqual([{ ok: true }, { ok: true }])
    expect(host.snapshot.features.map((f) => f.enabled)).toEqual([false, true, true, false])
  })

  it('reverts when refused or unanswered', async () => {
    const c = make()
    void c.resume()
    await until(() => view.status === 'online')
    const tickets = (): boolean | undefined => view.snapshot?.features[1].enabled
    host.refuse = 'nope'
    let res: unknown
    void c.setFeature('tickets', true).then((r) => (res = r))
    await until(() => res !== undefined, 100)
    expect(res).toEqual({ ok: false, error: 'refused', detail: 'nope' })
    expect(tickets()).toBe(false)
    host.on = false
    res = undefined
    void c.setFeature('tickets', true).then((r) => (res = r))
    await until(() => res !== undefined, ACK_TIMEOUT_MS / 10)
    expect(res).toEqual({ ok: false, error: 'timeout' })
    expect(tickets()).toBe(false)
  })

  it('ignores forged and rolled back states', async () => {
    void make().resume()
    await until(() => view.status === 'online')
    const old = host.messages.get(host.pairing.stateMessageId)!
    host.snapshot = { ...host.snapshot, bots: [] }
    host.publish()
    await until(() => view.snapshot?.bots.length === 0, POLL_MS)
    const seq = saved.stateSeq
    host.messages.set(host.pairing.stateMessageId, old)
    await run(POLL_MS * 2)
    host.messages.set(host.pairing.stateMessageId, { content: JSON.stringify({ v: 1, from: 'host', seq: 1e9, iv: 'AAAAAAAAAAAAAAAA', ct: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAA' }) })
    await run(POLL_MS * 2)
    await new Promise((r) => setImmediate(r))
    expect(view.snapshot?.bots.length).toBe(0)
    expect(saved.stateSeq).toBe(seq)
  })

  it('still reaches the PC after a reinstall', async () => {
    void make().resume()
    await until(() => view.status === 'online')
    clients[0].pause()
    await run(5000)
    const before = host.seen.length
    void make().resume()
    await until(() => host.seen.length > before)
  })

  it('stops when the PC is unpaired, and slows down on a rate limit', async () => {
    void make().resume()
    await until(() => view.status === 'online')
    host.rateLimited = true
    await run(POLL_MS)
    await new Promise((r) => setImmediate(r))
    expect(view.status).toBe('online')
    host.rateLimited = false
    host.revoked = true
    await until(() => view.status === 'revoked', POLL_MS)
  })
})

describe('update manifest', async () => {
  const { compareVersions, parseManifest } = await import('../src/update')
  const ok = { version: '0.2.0', sha256: 'a'.repeat(64), url: 'https://github.com/KDA-sparkle/darling/releases/download/v1.42.0/darling-remote-0.2.0.apk' }
  it('compares versions', () => {
    expect(compareVersions('0.2.0', '0.1.9')).toBe(1)
    expect(compareVersions('0.10.0', '0.9.0')).toBe(1)
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('0.0.0-dev', '0.1.0')).toBe(-1)
  })
  it('only accepts this repository', () => {
    expect(parseManifest(JSON.stringify(ok))).toEqual(ok)
    for (const url of ['https://evil.example/x.apk', 'https://github.com/other/repo/releases/download/v1/x.apk', `${ok.url}.exe`])
      expect(parseManifest(JSON.stringify({ ...ok, url }))).toBeNull()
    expect(parseManifest(JSON.stringify({ ...ok, sha256: 'x' }))).toBeNull()
    expect(parseManifest('nope')).toBeNull()
  })
})
