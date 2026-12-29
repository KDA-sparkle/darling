// Client discord.js-selfbot-v13 simulé : le test choisit, token par token, si
// la connexion réussit ou avec quelle erreur elle échoue.
import { EventEmitter } from 'node:events'

export const script = {
  /** token -> erreur à lever au login, ou null pour réussir. */
  outcome: new Map<string, Error | null>(),
  logins: [] as string[],
  /** token -> erreur signalée par la lib, dont login() ne se règle jamais. */
  hang: new Map<string, Error>(),
  clients: [] as Client[]
}

export class Client extends EventEmitter {
  user: { tag: string; displayAvatarURL: () => string } | null = null
  destroyed = false
  ws = { createShards: async () => true, reconnect: async () => true }
  constructor(_opts?: unknown) {
    super()
    script.clients.push(this)
  }
  async login(token: string): Promise<string> {
    script.logins.push(token)
    const silent = script.hang.get(token)
    if (silent) {
      setTimeout(() => this.emit('shardError', silent), 1)
      return new Promise<string>(() => undefined)
    }
    const err = script.outcome.get(token)
    if (err) throw err
    this.user = { tag: 'test#0001', displayAvatarURL: () => '' }
    setTimeout(() => this.emit('ready'), 1)
    return token
  }
  destroy(): void {
    this.destroyed = true
  }
}

export const tokenInvalid = (): Error => Object.assign(new Error('An invalid token was provided.'), { code: 'TOKEN_INVALID' })
export const cf403 = (): Error => new Error('Unexpected server response: 403')
export const netDown = (): Error => Object.assign(new Error('getaddrinfo ENOTFOUND discord.com'), { code: 'ENOTFOUND' })
