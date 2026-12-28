import { app } from 'electron'
import { join } from 'node:path'
import { moduleLog } from '../logging'
import { documentFile, parseObject, reportProblem } from '../vaultFile'
import { canSeal, hasClearUrl, openUrl, redactUrls, sealUrl, isUnreadable, reportReenter, secretsSaved, type Secret } from '../sealedUrl'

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
 * the first time it loads. An old file without an account is kept in `legacy`
 * until an account is chosen. A `webhookUrl` in a config is encrypted on disk.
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
  /** The old flat file, kept until the module has saved the rest elsewhere. */
  legacy(): Record<string, unknown> | null
  dropLegacy(): void
}

/** What an old flat file becomes. */
export interface Migrated {
  accountId: string | null
  /** Slot for data that has no account, in modules that work without one. */
  slot?: string
  enabled: boolean
  config: unknown
}

/**
 * Reads an old flat file holding any of `keys` next to `accountId` / `enabled`.
 * Null when the shape is not recognised: the file is then left alone, never
 * replaced by defaults.
 */
export function flatFile(
  raw: Record<string, unknown>,
  keys: string[],
  config: (raw: Record<string, unknown>) => unknown,
  noAccount?: string
): Migrated | null {
  const id = typeof raw.accountId === 'string' && raw.accountId ? raw.accountId : null
  const enabled = raw.enabled === true
  if (!keys.some((k) => raw[k] !== undefined)) {
    const bare = Object.keys(raw).every((k) => k === 'accountId' || k === 'enabled')
    return bare ? { accountId: id, enabled, config: undefined } : null
  }
  return { accountId: id, slot: id ? undefined : noAccount, enabled, config: config(raw) }
}

interface RawFile<C> {
  accountId: string | null
  accounts: Record<string, AccountSlice<C>>
  legacy?: Record<string, unknown>
  /** `legacy` holds settings still waiting for an account. */
  unowned?: boolean
}

type Obj = Record<string, unknown>
const URL_KEY = 'webhookUrl'
const isObject = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const copyOf = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T))

/** Where a config keeps its webhook URL (msglogger nests it under `config`). */
function urlHolder(config: unknown): Obj | null {
  for (const o of [config, isObject(config) ? config.config : null]) {
    if (isObject(o) && (URL_KEY in o || `${URL_KEY}Enc` in o)) return o
  }
  return null
}

/** `legacy` is only kept on disk: its URLs stay sealed in memory too. */
function sealAll(o: unknown): void {
  if (!o || typeof o !== 'object') return
  for (const v of Object.values(o)) sealAll(v)
  const url = (o as Obj)[URL_KEY]
  if (typeof url === 'string' && url) sealUrl(o as Obj, URL_KEY, {})
}

export function createPerAccountStore<C>(opts: {
  module: string
  defaults: C
  /** Clamp/clean a config object; defaults are spread in before this runs. */
  sanitize?: (config: C) => C
  /** Reads this module's old flat file; null when the shape is unknown. */
  migrate?: (raw: Record<string, unknown>) => Migrated | null
  /** Keep the old file's content until `dropLegacy` (data saved elsewhere). */
  keepLegacy?: boolean
  /** With keepLegacy: an account was chosen for the old file; true once the rest is saved. */
  adopt?: (legacy: Record<string, unknown>, accountId: string) => boolean
  /** The config's own sealed blob, besides URLs: alerted while unreadable. */
  sealed?: (config: C, accountId: string) => string | null
}): PerAccountStore<C> {
  const flog = moduleLog(opts.module)
  const dir = join(app.getPath('userData'), opts.module)
  const file = join(dir, 'config.json')

  const clean = (config: unknown): C => {
    const merged = { ...opts.defaults, ...(config && typeof config === 'object' ? (config as object) : {}) } as C
    return opts.sanitize ? opts.sanitize(merged) : merged
  }

  let data: RawFile<C> = { accountId: null, accounts: {} }

  const migrate = opts.migrate ?? ((raw) => flatFile(raw, ['config'], (r) => r.config))
  const secrets = new Map<string, Secret>()
  let lost = false
  let clear = false
  /** A new URL was taken since the launch. */
  let entered = false
  /** A config read from disk, its URL decrypted. */
  const read = (id: string, stored: unknown): C => {
    const config = copyOf(stored)
    const holder = urlHolder(config)
    if (holder) {
      const secret = openUrl(holder, URL_KEY)
      secrets.set(id, secret)
      if (secret.enc && secret.plain === undefined) lost = true
      if (!secret.enc && secret.plain) clear = true
    }
    return clean(config)
  }
  /** No new URL is accepted while it cannot be encrypted. */
  const guard = (next: C, previous: C): C => {
    const holder = urlHolder(next)
    const before = urlHolder(previous)?.[URL_KEY] ?? ''
    if (holder && holder[URL_KEY] && holder[URL_KEY] !== before && !canSeal()) {
      holder[URL_KEY] = before
      entered = false
      reportProblem(opts.module, 'noKey', file)
    } else if (holder && holder[URL_KEY] && holder[URL_KEY] !== before) entered = true
    return next
  }

  // May hold webhook URLs and encrypted cookies: never replaced when unreadable,
  // and a shape nobody recognises counts as unreadable.
  const disk = documentFile<Record<string, unknown>>(file, {
    name: opts.module,
    parse: (text) =>
      parseObject(text, (o) => (o.accounts === undefined ? !Object.keys(o).length || migrate(o) !== null : isObject(o.accounts))),
    empty: () => ({}),
    bakOf: (text) => (hasClearUrl(text, URL_KEY) ? null : text),
    redact: redactUrls(URL_KEY)
  })
  const raw = disk.load()
  let migrated = false

  if (isObject(raw.accounts)) {
    // Already the new shape.
    data.accountId = typeof raw.accountId === 'string' ? raw.accountId : null
    for (const [id, slice] of Object.entries(raw.accounts)) {
      const s = (slice || {}) as Record<string, unknown>
      data.accounts[id] = { enabled: s.enabled === true, config: read(id, s.config) }
    }
    if (isObject(raw.legacy)) {
      data.legacy = raw.legacy
      data.unowned = raw.unowned === true
    }
  } else if (Object.keys(raw).length) {
    // Old flat format: the one read above is migrated and saved once.
    const old = migrate(raw)
    if (old) {
      data.accountId = old.accountId
      const key = old.accountId ?? old.slot
      if (key) data.accounts[key] = { enabled: !!old.accountId && old.enabled, config: read(key, old.config) }
      // settings without an account wait for one; plain defaults are not data
      else if (JSON.stringify(clean(old.config)) !== JSON.stringify(clean(undefined))) data.unowned = true
      if (opts.keepLegacy || data.unowned) data.legacy = copyOf(raw)
      migrated = true
      flog.info('config migrée vers le format par compte')
    }
  }

  const deadBlob = (): boolean => !!opts.sealed && Object.entries(data.accounts).some(([id, s]) => isUnreadable(opts.sealed!(s.config, id)))

  const save = (quiet?: boolean): void => {
    const doc = copyOf(data)
    for (const [id, slice] of Object.entries(doc.accounts)) {
      const holder = urlHolder(slice.config)
      if (!holder) continue
      let secret = secrets.get(id)
      if (!secret) secrets.set(id, (secret = {}))
      sealUrl(holder, URL_KEY, secret)
    }
    sealAll(doc.legacy)
    if (!disk.save(doc as unknown as Record<string, unknown>, quiet)) return
    if (entered) secretsSaved(file, ['noKey'])
    entered = false
    // only a file that had such a secret may declare them all readable
    if ((lost || opts.sealed) && !deadBlob() && ![...secrets.values()].some((s) => s.enc && s.plain === undefined)) secretsSaved(file, ['reenter'])
  }
  // an URL still clear on disk is encrypted as soon as it can be
  if (migrated || ((clear || (data.legacy && hasClearUrl(JSON.stringify(data.legacy), URL_KEY))) && canSeal())) save(true)
  if (lost) reportProblem(opts.module, 'reenter', file)
  else if (deadBlob()) reportReenter(opts.module, file)

  const ensure = (id: string): AccountSlice<C> => {
    if (!data.accounts[id]) data.accounts[id] = { enabled: false, config: clean(undefined) }
    return data.accounts[id]
  }

  return {
    getCurrentAccountId: () => data.accountId,
    setCurrentAccountId: (id) => {
      data.accountId = id || null
      // the first account chosen gets the settings the old file had without one
      const old = id && data.unowned && data.legacy && !data.accounts[id] ? migrate(data.legacy) : null
      if (old && id) {
        data.accounts[id] = { enabled: false, config: read(id, old.config) }
        data.unowned = false
        if (!opts.keepLegacy || opts.adopt?.(data.legacy!, id)) delete data.legacy
        else data.legacy = { ...data.legacy, accountId: id }
        if (lost) reportProblem(opts.module, 'reenter', file)
          else if (deadBlob()) reportReenter(opts.module, file)
      }
      save()
    },
    getConfig: (accountId) => (accountId && data.accounts[accountId] ? clean(data.accounts[accountId].config) : clean(undefined)),
    getEnabled: (accountId) => (accountId ? data.accounts[accountId]?.enabled === true : false),
    setConfig: (accountId, config) => {
      if (!accountId) return clean(config)
      const slice = ensure(accountId)
      slice.config = guard(clean(config), slice.config)
      save()
      return slice.config
    },
    patchConfig: (accountId, patch) => {
      if (!accountId) return clean(patch as C)
      const slice = ensure(accountId)
      slice.config = guard(clean({ ...slice.config, ...(patch || {}) } as C), slice.config)
      save()
      return slice.config
    },
    setEnabled: (accountId, on) => {
      if (!accountId) return
      ensure(accountId).enabled = !!on
      save()
    },
    accountIds: () => Object.keys(data.accounts),
    legacy: () => data.legacy ?? null,
    dropLegacy: () => {
      if (!data.legacy || data.unowned) return
      delete data.legacy
      save(true)
    },
    forget: (accountId) => {
      if (data.accounts[accountId]) {
        delete data.accounts[accountId]
        secrets.delete(accountId)
        if (data.accountId === accountId) data.accountId = null
        save()
      }
    }
  }
}
