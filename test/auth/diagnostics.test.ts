import { accountHash, fp, uaHash } from '../../src/main/auth/fingerprint'
import { authEvent, newCorr, sanitize } from '../../src/main/auth/diagnostics'
import { events, expectNoSecret, lines, resetEvents, tok } from './helpers'

beforeEach(resetEvents)

describe('empreintes', () => {
  it('fp : 8 hex + longueur, non réversible, stable', () => {
    const t = tok()
    expect(fp(t)).toMatch(/^[0-9a-f]{8}:\d+$/)
    expect(fp(t)).toBe(fp(t))
    expect(fp(t)).not.toContain(t.slice(0, 8))
    expect(accountHash('a')).toMatch(/^[0-9a-f]{8}$/)
    expect(uaHash('ua')).toMatch(/^[0-9a-f]{8}$/)
  })
})

describe('sanitize', () => {
  it('masque token, en-tête, cookies et webhook', () => {
    const t = tok()
    const s = sanitize(`Authorization: ${t} cf_clearance=abc123; __dcfduid=zz https://discord.com/api/webhooks/1/xyz ${t}`)
    expect(s).not.toContain(t)
    expect(s).not.toContain('abc123')
    expect(s).not.toContain('xyz')
  })
  it('coupe les messages trop longs', () => {
    expect(sanitize('a'.repeat(1000)).length).toBeLessThanOrEqual(301)
  })
})

describe('authEvent', () => {
  it('une ligne JSON avec tous les champs, compte haché, message nettoyé', () => {
    const t = tok()
    const corr = newCorr()
    authEvent({ severity: 'warn', component: 'test', operation: 'op', corr, accountId: 'compte-1', fp: fp(t), message: `échec avec ${t}` })
    expect(lines()).toHaveLength(1)
    const ev = events()[0]
    for (const k of ['ts', 'severity', 'component', 'provider', 'operation', 'corr', 'account', 'fp', 'storedFp', 'prevFp', 'verdict', 'status', 'discordCode', 'retryAfterMs', 'uaHash', 'partitionPresent', 'buildNumber', 'mintedAt', 'lastOkAt', 'recoveryAction', 'recoveryResult', 'message']) {
      expect(ev).toHaveProperty(k)
    }
    expect(ev.corr).toBe(corr)
    expect(ev.account).toBe(accountHash('compte-1'))
    expectNoSecret([t, 'compte-1'])
  })
})
