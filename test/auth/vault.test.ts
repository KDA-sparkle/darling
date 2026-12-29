import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { state } from './mocks/electron'
import { addEntry, listEntries, markEntry, patchEntry, readToken, revealEntry, revealEntrySecret, setEntryCredentials } from '../../src/main/vault'
import { fp } from '../../src/main/auth/fingerprint'
import { events, expectNoSecret, resetEvents, tok } from './helpers'

const file = () => join(state.userData, 'data', 'vault.json')
type Raw = { accounts?: Record<string, unknown>[] } | Record<string, unknown>[]
const rawEntries = (): Record<string, unknown>[] => {
  const d = JSON.parse(readFileSync(file(), 'utf8')) as Raw
  return Array.isArray(d) ? d : (d.accounts ?? (Object.values(d).find(Array.isArray) as Record<string, unknown>[]))
}
const rewrite = (fn: (e: Record<string, unknown>[]) => void): void => {
  const d = JSON.parse(readFileSync(file(), 'utf8')) as Raw
  const list = Array.isArray(d) ? d : ((d as { accounts?: Record<string, unknown>[] }).accounts ?? (Object.values(d).find(Array.isArray) as Record<string, unknown>[]))
  fn(list)
  writeFileSync(file(), JSON.stringify(d))
}

beforeEach(() => {
  resetEvents()
  state.encryption = true
})

describe('coffre', () => {
  it('écriture : empreinte, somme, date ; relecture identique ; espaces retirés', () => {
    const t = tok('300000000000000001')
    const [e] = addEntry('a', `  ${t}\n`).slice(-1)
    expect(e.mintedAt).toBeTypeOf('number')
    const stored = rawEntries().find((x) => x.id === e.id)!
    expect(stored.storedFp).toBe(fp(t))
    expect(stored.sum).toMatch(/^[0-9a-f]{16}$/)
    expect(revealEntry(e.id)).toBe(t)
    expectNoSecret([t])
  })

  it('token + cookie en une seule écriture', () => {
    const t1 = tok('300000000000000002', 'B')
    const t2 = tok('300000000000000002', 'C')
    const id = addEntry('b', t1, null, 'cf_clearance=old').slice(-1)[0].id
    patchEntry(id, { token: t2, cookie: 'cf_clearance=new' })
    expect(revealEntry(id)).toBe(t2)
    expect(revealEntrySecret(id, 'cookie')).toBe('cf_clearance=new')
    setEntryCredentials(id, t1, null) // cookie null : gardé tel quel
    expect(revealEntrySecret(id, 'cookie')).toBe('cf_clearance=new')
  })

  it('un octet abîmé : cette entrée est signalée corrompue, les autres se lisent', () => {
    const good = addEntry('ok', tok('300000000000000003')).slice(-1)[0].id
    const bad = addEntry('ko', tok('300000000000000004')).slice(-1)[0].id
    rewrite((list) => {
      const e = list.find((x) => x.id === bad)!
      const enc = String(e.enc)
      e.enc = (enc[0] === 'Z' ? 'Y' : 'Z') + enc.slice(1)
    })
    expect(readToken(bad)).toEqual({ ok: false, code: 'VAULT_CORRUPT_ENTRY' })
    expect(readToken(good).ok).toBe(true)
    const metas = listEntries()
    expect(metas.find((m) => m.id === bad)?.corrupt).toBe(true)
    expect(metas.find((m) => m.id === good)?.corrupt).toBeFalsy()
    expect(rawEntries().some((x) => x.id === bad)).toBe(true) // gardée, pas supprimée
    expect(events().some((e) => e.operation === 'VAULT_CORRUPT_ENTRY')).toBe(true)
  })

  it('token tronqué : signalé mais servi (entrée ancienne)', () => {
    const t = 'abcdefghijklmnopqrstuvwxyz0123'
    const id = addEntry('trunc', t).slice(-1)[0].id
    expect(readToken(id)).toEqual({ ok: true, token: t })
    expect(listEntries().find((m) => m.id === id)?.corrupt).toBe(true)
  })

  it('empreinte enregistrée différente : événement VAULT_INTEGRITY, la valeur est servie', () => {
    const t = tok('300000000000000005')
    const id = addEntry('fp', t).slice(-1)[0].id
    rewrite((list) => {
      list.find((x) => x.id === id)!.storedFp = 'deadbeef:1'
    })
    expect(readToken(id)).toEqual({ ok: true, token: t })
    expect(events().some((e) => e.operation === 'VAULT_INTEGRITY')).toBe(true)
  })

  it('coffre d’avant les métadonnées : lu sans erreur, rien n’est signalé', () => {
    const t = tok('300000000000000006')
    const id = addEntry('old', t).slice(-1)[0].id
    rewrite((list) => {
      const e = list.find((x) => x.id === id)!
      for (const k of ['sum', 'storedFp', 'mintedAt', 'lastOkAt', 'lastFailAt', 'revokedAt', 'corruptAt']) delete e[k]
    })
    expect(readToken(id)).toEqual({ ok: true, token: t })
    const m = listEntries().find((x) => x.id === id)!
    expect(m.corrupt).toBeFalsy()
    expect(m.revoked).toBeFalsy()
  })

  it('chiffrement indisponible : code distinct, pas « token invalide », rien n’est effacé', () => {
    const id = addEntry('dpapi', tok('300000000000000007')).slice(-1)[0].id
    state.encryption = false
    expect(readToken(id)).toEqual({ ok: false, code: 'ENCRYPTION_UNAVAILABLE' })
    expect(() => addEntry('x', tok())).toThrow('encryption-unavailable')
    state.encryption = true
    expect(readToken(id).ok).toBe(true)
  })

  it('token révoqué : une copie plus ancienne restaurée ne le fait pas revenir comme valide', () => {
    const t = tok('300000000000000008')
    const id = addEntry('rev', t).slice(-1)[0].id
    const old = file() + '.old-copy'
    copyFileSync(file(), old)
    markEntry(id, 'revoked')
    expect(listEntries().find((m) => m.id === id)?.revoked).toBe(true)
    copyFileSync(old, file()) // restauration d'une sauvegarde d'avant la révocation
    expect(listEntries().find((m) => m.id === id)?.revoked).toBe(true)
    expect(rawEntries().some((x) => x.id === id)).toBe(true) // signalée, gardée (sa session peut le renouveler)
  })

  it('un nouveau token efface le signalement de révocation', () => {
    const id = addEntry('renew', tok('300000000000000009', 'D')).slice(-1)[0].id
    markEntry(id, 'revoked')
    patchEntry(id, { token: tok('300000000000000009', 'E') })
    expect(listEntries().find((m) => m.id === id)?.revoked).toBeFalsy()
  })
})
