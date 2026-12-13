import { app } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { moduleLog } from '../logging'

/**
 * Per-account config store for selfbot modules (hub rework, Option B).
 *
 * Each module keeps ONE file `userData/<module>/config.json` shaped like:
 *   { "accountId": "<currently selected>", "accounts": { "<id>": { enabled, config } } }
 *
 * - `accountId` is the account the module is currently pointed at (driven by the
 *   module page's account picker or by the hub's active account).
 * - `accounts[id]` holds that account's own enabled flag + config, so every
 *   account remembers its own parameters and activity independently.
 *
 * It migrates the old flat format `{ accountId, enabled, config }` automatically
 * the first time it loads.
 */

export interface AccountSlice<C> {
  enabled: boolean
  config: C
}

export interface PerAccountStore<C> {
  /** The account the module is currently pointed at (may be null). */
  getCurrentAccountId(): string | null
  /** Set the current account (persisted). Does not create a slice. */
  setCurrentAccountId(id: string | null): void
  /** Config for an account (defaults, sanitized, if the slice is missing). */
  getConfig(accountId: string | null): C
  /** Enabled flag for an account (false if missing). */
  getEnabled(accountId: string | null): boolean
  /** Replace the whole config for an account (sanitized + persisted). */
  setConfig(accountId: string | null, config: C): C
  /** Shallow-merge a patch into an account's config (sanitized + persisted). */
  patchConfig(accountId: string | null, patch: Partial<C>): C
  /** Set an account's enabled flag (persisted). */
  setEnabled(accountId: string | null, on: boolean): void
  /** Every account id that has a saved slice. */
  accountIds(): string[]
  /** Drop an account's slice entirely (e.g. account removed from the vault). */
  forget(accountId: string): void
}

interface RawFile<C> {
  accountId: string | null
  accounts: Record<string, AccountSlice<C>>
}

export function createPerAccountStore<C>(opts: {
  module: string
  defaults: C
  /** Clamp/clean a config object; defaults are spread in before this runs. */
  sanitize?: (config: C) => C
}): PerAccountStore<C> {
  const flog = moduleLog(opts.module)
  const dir = join(app.getPath('userData'), opts.module)
  const file = join(dir, 'config.json')

  const clean = (config: unknown): C => {
    const merged = { ...opts.defaults, ...(config && typeof config === 'object' ? (config as object) : {}) } as C
    return opts.sanitize ? opts.sanitize(merged) : merged
  }

  let data: RawFile<C> = { accountId: null, accounts: {} }

  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (raw && typeof raw === 'object' && raw.accounts && typeof raw.accounts === 'object') {
        // Already the new shape.
        data.accountId = typeof raw.accountId === 'string' ? raw.accountId : null
        for (const [id, slice] of Object.entries(raw.accounts as Record<string, unknown>)) {
          const s = (slice || {}) as Record<string, unknown>
          data.accounts[id] = { enabled: s.enabled === true, config: clean(s.config) }
        }
      } else if (raw && typeof raw === 'object') {
        // Legacy flat format { accountId, enabled, config } → migrate.
        const id = typeof raw.accountId === 'string' ? raw.accountId : null
        data.accountId = id
        if (id) {
          data.accounts[id] = { enabled: raw.enabled === true, config: clean(raw.config) }
        }
        flog.info('config migrée vers le format par compte')
      }
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }

  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify(data, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }
  // Persist the (possibly migrated) shape once up front.
  save()

  const ensure = (id: string): AccountSlice<C> => {
    if (!data.accounts[id]) data.accounts[id] = { enabled: false, config: clean(undefined) }
    return data.accounts[id]
  }

  return {
    getCurrentAccountId: () => data.accountId,
    setCurrentAccountId: (id) => {
      data.accountId = id || null
      save()
    },
    getConfig: (accountId) => (accountId && data.accounts[accountId] ? clean(data.accounts[accountId].config) : clean(undefined)),
    getEnabled: (accountId) => (accountId ? data.accounts[accountId]?.enabled === true : false),
    setConfig: (accountId, config) => {
      if (!accountId) return clean(config)
      const slice = ensure(accountId)
      slice.config = clean(config)
      save()
      return slice.config
    },
    patchConfig: (accountId, patch) => {
      if (!accountId) return clean(patch as C)
      const slice = ensure(accountId)
      slice.config = clean({ ...slice.config, ...(patch || {}) } as C)
      save()
      return slice.config
    },
    setEnabled: (accountId, on) => {
      if (!accountId) return
      ensure(accountId).enabled = !!on
      save()
    },
    accountIds: () => Object.keys(data.accounts),
    forget: (accountId) => {
      if (data.accounts[accountId]) {
        delete data.accounts[accountId]
        if (data.accountId === accountId) data.accountId = null
        save()
      }
    }
  }
}
