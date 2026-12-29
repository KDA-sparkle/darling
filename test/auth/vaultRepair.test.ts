import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { safeStorage, state } from './mocks/electron'
import { addEntry, listEntries, markEntry, readToken, revealEntrySecret } from '../../src/main/vault'
import { reseal } from '../../src/main/modules/backup/secrets'
import { blobSum, fp } from '../../src/main/auth/fingerprint'
import { events, expectNoSecret, resetEvents, tok } from './helpers'

const keys = vi.hoisted(() => ({ backup: null as Buffer | null }))
// la clé de la sauvegarde vient de PowerShell (DPAPI) : simulé
vi.mock('node:child_process', () => ({
  execFile: (_f: string, _a: string[], _o: unknown, done: (e: Error | null, out: string) => void) => {
    queueMicrotask(() => done(null, keys.backup!.toString('base64')))
    return { stdin: { on: () => undefined, end: () => undefined } }
  }
}))

type Raw = { id: string; enc: string; sum?: string; storedFp?: string; revokedAt?: number; corruptAt?: number }
const dir = join(state.userData, 'data')
const file = join(dir, 'vault.json')
const list = (): Raw[] => JSON.parse(readFileSync(file, 'utf8')) as Raw[]
const raw = (id: string): Raw => list().find((e) => e.id === id)!
const edit = (id: string, change: Partial<Raw>): void => {
  const all = list()
  Object.assign(all.find((e) => e.id === id)!, change)
  writeFileSync(file, JSON.stringify(all))
}
const sealed = (value: string): string => safeStorage.encryptString(value).toString('base64')
const add = (token: string, cookie: string | null = null): string => addEntry('a', token, null, cookie).at(-1)!.id
const meta = (id: string) => listEntries().find((e) => e.id === id)!
const expectRepaired = (id: string, token: string): void => {
  expect(readToken(id)).toEqual({ ok: true, token })
  expect(raw(id).sum).toBe(blobSum(raw(id).enc))
  expect(raw(id).storedFp).toBe(fp(token))
  expect(meta(id).corrupt).toBe(false)
}

beforeEach(() => {
  rmSync(dir, { recursive: true, force: true })
  resetEvents()
  state.encryption = true
})
afterEach(() => vi.restoreAllMocks())

describe('coffre : somme et empreinte anciennes', () => {
  it('sauvegarde importée sous une autre clé : somme recalculée, cookie relu', async () => {
    // blobs « v10 » comme sous Windows : AES-256-GCM avec la clé de l'installation
    let key = randomBytes(32)
    vi.spyOn(safeStorage, 'encryptString').mockImplementation((s) => {
      const iv = randomBytes(12)
      const c = createCipheriv('aes-256-gcm', key, iv)
      return Buffer.concat([Buffer.from('v10'), iv, c.update(s, 'utf8'), c.final(), c.getAuthTag()])
    })
    vi.spyOn(safeStorage, 'decryptString').mockImplementation((b) => {
      const d = createDecipheriv('aes-256-gcm', key, b.subarray(3, 15))
      d.setAuthTag(b.subarray(-16))
      return Buffer.concat([d.update(b.subarray(15, -16)), d.final()]).toString('utf8')
    })
    const platform = process.platform
    Object.defineProperty(process, 'platform', { value: 'win32' })
    try {
      const t = tok('600000000000000001')
      const id = add(t, 'cf_clearance=factice')
      const files = [{ rel: 'data/vault.json', data: readFileSync(file) }]
      keys.backup = key
      key = randomBytes(32)
      const localState = Buffer.from(JSON.stringify({ os_crypt: { encrypted_key: Buffer.from('DPAPIfactice').toString('base64') } }))
      expect((await reseal(files, localState)).size).toBe(0)
      writeFileSync(file, files[0].data)
      expect(raw(id).sum).toBe(blobSum(raw(id).enc))
      expectRepaired(id, t)
      expect(revealEntrySecret(id, 'cookie')).toBe('cf_clearance=factice')
    } finally {
      Object.defineProperty(process, 'platform', { value: platform })
    }
  })

  it('coffre déjà touché (même token rechiffré, ancienne somme) : servi et réparé', () => {
    const t = tok('600000000000000002')
    const odd = 'abcdefghijklmnopqrstuvwxyz0123'
    const a = add(t)
    const b = add(odd)
    for (const [id, value] of [[a, t], [b, odd]]) edit(id, { enc: sealed(value), sum: '0000000000000000', corruptAt: 1 })
    expect(meta(a).corrupt).toBe(false)
    expectRepaired(a, t)
    expect(readToken(b)).toEqual({ ok: true, token: odd })
    expect(raw(b).sum).toBe(blobSum(raw(b).enc))
    expectNoSecret([t, odd])
  })

  it('aller-retour 1.120.1 : nouveau token sous l’ancienne somme et empreinte', () => {
    const old = tok('600000000000000003', 'B')
    const next = tok('600000000000000003', 'C')
    const id = add(old)
    markEntry(id, 'revoked')
    edit(id, { enc: sealed(next) })
    expectRepaired(id, next)
    expect(meta(id).revoked).toBe(false)
    expectNoSecret([old, next])
  })

  it('empreinte seule ancienne : remise à jour', () => {
    const t = tok('600000000000000004')
    const id = add(t)
    edit(id, { storedFp: 'deadbeef:1' })
    expectRepaired(id, t)
  })

  it('secret vraiment abîmé : signalé, conservé tel quel', () => {
    const t = tok('600000000000000005')
    const dead = add(t)
    const garbage = add(t)
    const stranger = add(t)
    edit(dead, { enc: Buffer.from('abîmé').toString('base64') })
    edit(garbage, { enc: sealed('pas un token') })
    edit(stranger, { enc: sealed('cf_clearance=ailleurs-0123456789') })
    for (const id of [dead, garbage, stranger]) {
      const before = raw(id)
      expect(readToken(id)).toEqual({ ok: false, code: 'VAULT_CORRUPT_ENTRY' })
      expect(raw(id)).toEqual({ ...before, corruptAt: expect.any(Number) })
    }
    expect(listEntries()).toHaveLength(3)
  })

  it('écriture impossible pendant la réparation : servi, fichier intact', () => {
    const next = tok('600000000000000006', 'D')
    const id = add(tok('600000000000000006', 'E'))
    edit(id, { enc: sealed(next) })
    const before = readFileSync(file, 'utf8')
    const block = `${file}.${process.pid}.tmp`
    mkdirSync(block)
    expect(readToken(id)).toEqual({ ok: true, token: next })
    expect(readFileSync(file, 'utf8')).toBe(before)
    rmSync(block, { recursive: true })
    expectRepaired(id, next)
  })

  it('révoqué puis connexion réussie : marque et empreinte retirées', () => {
    const t = tok('600000000000000007')
    const id = add(t)
    markEntry(id, 'revoked')
    expect(meta(id).revoked).toBe(true)
    markEntry(id, 'ok')
    expect(meta(id).revoked).toBe(false)
    expect(raw(id).revokedAt).toBeUndefined()
    expect(readFileSync(join(dir, 'revoked.json'), 'utf8')).not.toContain(fp(t))
    expect(events().some((e) => e.operation === 'revoke')).toBe(true)
  })
})
