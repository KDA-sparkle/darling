// Messages de Get Profile, User Search et Guild Tag quand Discord refuse.
import GetProfileDriver from '../../src/main/modules/getprofile/profile.js'
import GuildTagDriver from '../../src/main/modules/guildtag/tag.js'
import UserSearchDriver from '../../src/main/modules/usersearch/search.js'

const BARE = 'Accès refusé par Discord (HTTP 401). Si ça continue, reconnecte le compte.'
const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const page = (): Response =>
  new Response('<html><title>Just a moment...</title>cloudflare</html>', { status: 403, headers: { 'content-type': 'text/html' } })

async function errors(make: () => Response): Promise<string[]> {
  vi.stubGlobal('fetch', vi.fn(async () => make()))
  const [profile, search, tag] = [new GetProfileDriver(), new UserSearchDriver(), new GuildTagDriver()] as any[]
  for (const d of [profile, search, tag]) d.token = 'fake.token.value'
  const id = '100000000000000001'
  const all = [await profile.fetchProfile(id), await search.search(id), await tag.applyTag(id)]
  return all.map((r) => r.error)
}

describe('refus de Discord', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('401 code 0 : n affirme rien sur le token', async () => {
    expect(await errors(() => json(401, { code: 0, message: '401: Unauthorized' }))).toEqual([BARE, BARE, BARE])
  })

  it('403 HTML sans cf-mitigated : Cloudflare', async () => {
    for (const e of await errors(page)) expect(e).toBe('Bloqué par Cloudflare (défi navigateur demandé).')
  })

  it('429 : le délai, en français, sur les trois', async () => {
    for (const e of await errors(() => json(429, { message: 'You are being rate limited.', retry_after: 3 })))
      expect(e).toBe('Discord limite les requêtes, réessaie dans 3 s.')
  })

  it('400 avec message : Guild Tag garde la raison de Discord', async () => {
    const [, , tag] = await errors(() => json(400, { code: 50035, message: 'Invalid Form Body' }))
    expect(tag).toBe('Invalid Form Body')
  })
})
