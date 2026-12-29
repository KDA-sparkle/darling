import { useEffect, useState, type ReactNode } from 'react'
import { KeyRound, Loader2, LogIn, MonitorDown, Plug, PlugZap, RefreshCw, ShieldCheck, Trash2, UserRound } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import type { CapturedUser } from '@shared/token'
import type { VaultEntryMeta } from '@shared/ipc'
import { appNotify } from '../lib/appNotify'

/**
 * Lets a token module connect by (a) one of the automatic capture flows, an
 * ephemeral Discord login window, or import from the installed client, or
 * (b) a saved vault entry, or (c) a pasted one-off token.
 * The token value is resolved in main and never kept in the renderer beyond the
 * single onConnect call (plus an optional, explicit save to the vault).
 */
export function TokenPicker({
  connected,
  connectedLabel,
  busy,
  onConnect,
  onDisconnect
}: {
  connected: boolean
  connectedLabel?: string | null
  busy?: boolean
  onConnect: (opts: { vaultId?: string; token?: string }) => void
  onDisconnect: () => void
}): ReactNode {
  const { t, vault, refreshVault } = useApp()
  const [mode, setMode] = useState<'vault' | 'paste'>(vault.length ? 'vault' : 'paste')
  const [vaultId, setVaultId] = useState(vault[0]?.id ?? '')
  const [token, setToken] = useState('')

  const [localOk, setLocalOk] = useState(false)
  const [auto, setAuto] = useState<null | 'login' | 'local'>(null)
  const [autoErr, setAutoErr] = useState<string | null>(null)
  const [save, setSave] = useState(true)
  const [candidates, setCandidates] = useState<CapturedUser[] | null>(null)
  const [reconnecting, setReconnecting] = useState<string | null>(null)

  useEffect(() => {
    window.api.token.localAvailable().then(setLocalOk).catch(() => setLocalOk(false))
  }, [])

  const errMsg = (code: string): string => {
    switch (code) {
      case 'cancelled':
        return t('tok.err.cancelled')
      case 'invalid-token':
        return t('tok.err.invalid')
      case 'unavailable':
        return t('tok.err.unavailable')
      case 'no-valid-token':
        return t('tok.err.none')
      case 'session-expired':
        return t('tok.err.sessionExpired')
      case 'no-session':
        return t('tok.err.noSession')
      case 'account-mismatch':
        return t('tok.err.sessionMismatch')
      case 'load-failed':
      case 'NETWORK':
        return t('tok.err.network')
      case 'SERVER':
        return t('tok.err.server')
      case 'RATE_LIMITED':
        return t('tok.err.rateLimited')
      case 'BLOCKED':
        return t('tok.err.blocked')
      case 'RESTRICTED':
        return t('tok.err.restricted')
      case 'INVALID_CREDENTIAL':
        return t('tok.err.invalid')
      case 'UNKNOWN':
      case 'refresh-failed':
        return t('tok.err.refresh')
      default:
        return t('tok.err.generic', { msg: code })
    }
  }

  const finalize = async (u: CapturedUser): Promise<void> => {
    if (save) {
      try {
        // Save the token AND the captured cf_clearance cookie, bound to this
        // account, then connect by vaultId so the cookie/fingerprint load.
        const list = await window.api.vault.add(
          u.origin || u.username || 'Discord',
          u.token,
          u.username,
          u.cookie ?? null,
          u.partition ?? null
        )
        await refreshVault()
        setCandidates(null)
        const added = list[list.length - 1]
        if (added) {
          onConnect({ vaultId: added.id })
          return
        }
      } catch (e) {
        // the connection still proceeds, but say the account was not saved; a vault
        // failure already raises its own toast from the shell
        setAutoErr(t('tok.err.notSaved'))
        if (!(e as Error).message.includes('vault-'))
          appNotify({ level: 'error', title: t('vault.problem.title'), message: t('tok.err.notSaved'), ttl: 0 })
      }
    }
    setCandidates(null)
    onConnect({ token: u.token })
  }

  const removeAccount = async (v: VaultEntryMeta): Promise<void> => {
    if (!confirm(t('tok.delConfirm', { name: v.username || v.label }))) return
    const list = await window.api.vault.remove(v.id)
    await refreshVault()
    if (vaultId === v.id) setVaultId(list[0]?.id ?? '')
  }

  // Silent re-login from the account's persistent web session: gets a fresh
  // token without asking for the password, then reconnects if it is selected.
  const reconnect = async (v: VaultEntryMeta): Promise<void> => {
    setReconnecting(v.id)
    try {
      const r = await window.api.vault.refresh(v.id)
      await refreshVault()
      if (r.ok) {
        if (vaultId === v.id && connected) onConnect({ vaultId: v.id })
      } else {
        setAutoErr(errMsg(r.error ?? 'refresh-failed'))
      }
    } catch (e) {
      setAutoErr(errMsg((e as Error).message))
    } finally {
      setReconnecting(null)
    }
  }

  const doLogin = async (): Promise<void> => {
    setAutoErr(null)
    setCandidates(null)
    setAuto('login')
    try {
      const r = await window.api.token.loginCapture()
      if (r.ok) await finalize(r.user)
      else setAutoErr(errMsg(r.error))
    } catch (e) {
      setAutoErr(errMsg((e as Error).message))
    } finally {
      setAuto(null)
    }
  }

  const doLocal = async (): Promise<void> => {
    setAutoErr(null)
    setCandidates(null)
    setAuto('local')
    try {
      const r = await window.api.token.localScan()
      if (!r.ok) setAutoErr(errMsg(r.error))
      else if (r.users.length === 1) await finalize(r.users[0])
      else setCandidates(r.users)
    } catch (e) {
      setAutoErr(errMsg((e as Error).message))
    } finally {
      setAuto(null)
    }
  }

  if (connected)
    return (
      <div className="panel flex items-center gap-3 p-4">
        <PlugZap className="size-5 text-ok" />
        <span className="flex-1 text-[13px] font-medium text-ink">{connectedLabel}</span>
        <button className="btn-quiet" onClick={onDisconnect}>
          {t('tok.forget')}
        </button>
      </div>
    )

  const working = busy || auto !== null

  return (
    <div className="panel space-y-4 p-5">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
        <KeyRound className="size-4 text-accent" /> {t('tok.title')}
      </div>

      {/* ---------------------------------------------- automatic capture */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-faint">{t('tok.auto')}</div>
        <div className={cx('grid gap-2', localOk ? 'grid-cols-2' : 'grid-cols-1')}>
          <button className="btn-primary" disabled={working} onClick={doLogin} title={t('tok.loginHint')}>
            {auto === 'login' ? <Loader2 className="size-4 animate-spin" /> : <LogIn className="size-4" />}
            {t('tok.login')}
          </button>
          {localOk && (
            <button className="btn-quiet" disabled={working} onClick={doLocal} title={t('tok.localHint')}>
              {auto === 'local' ? <Loader2 className="size-4 animate-spin" /> : <MonitorDown className="size-4" />}
              {t('tok.local')}
            </button>
          )}
        </div>

        {auto && (
          <p className="flex items-center gap-1.5 text-[11.5px] text-muted">
            <Loader2 className="size-3 animate-spin" />
            {auto === 'login' ? t('tok.capturing') : t('tok.scanning')}
          </p>
        )}
        {autoErr && <p className="text-[11.5px] text-danger">{autoErr}</p>}

        {/* account chooser when the local scan found more than one */}
        {candidates && (
          <div className="space-y-1.5 rounded-lg border border-line/10 bg-raised/40 p-2">
            <div className="px-1 text-[11px] text-faint">{t('tok.pick')}</div>
            {candidates.map((u) => (
              <button
                key={u.token}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] text-ink transition hover:bg-white/[0.06]"
                onClick={() => finalize(u)}
              >
                <UserRound className="size-4 text-accent" />
                <span className="flex-1 truncate">{u.username ?? '-'}</span>
                {u.origin && <span className="text-[10.5px] text-faint">{u.origin}</span>}
              </button>
            ))}
          </div>
        )}

        <label className="flex items-center gap-2 text-[11.5px] text-muted">
          <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
          <ShieldCheck className="size-3.5 text-ok" />
          {t('tok.save')}
        </label>
      </div>

      {/* ------------------------------------------------- manual fallback */}
      <div className="flex items-center gap-2 pt-1">
        <span className="h-px flex-1 bg-line/10" />
        <span className="text-[10.5px] uppercase tracking-[0.12em] text-faint">{t('tok.manual')}</span>
        <span className="h-px flex-1 bg-line/10" />
      </div>

      <div className="inline-flex rounded-lg border border-line/10 bg-raised/50 p-0.5 text-[12px]">
        <button
          className={cx('rounded-md px-3 py-1 font-medium', mode === 'vault' ? 'bg-accent/80 text-white' : 'text-muted')}
          onClick={() => setMode('vault')}
        >
          {t('tok.vault')}
        </button>
        <button
          className={cx('rounded-md px-3 py-1 font-medium', mode === 'paste' ? 'bg-accent/80 text-white' : 'text-muted')}
          onClick={() => setMode('paste')}
        >
          {t('tok.paste')}
        </button>
      </div>

      {mode === 'vault' ? (
        vault.length ? (
          <div className="space-y-1.5">
            {vault.map((v) => (
              <div
                key={v.id}
                className={cx(
                  'flex items-center gap-2 rounded-lg border px-2.5 py-2 transition',
                  vaultId === v.id ? 'border-accent/60 bg-accent/10' : 'border-line/10 hover:border-line/25'
                )}
              >
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  onClick={() => setVaultId(v.id)}
                >
                  <UserRound className={cx('size-4 shrink-0', vaultId === v.id ? 'text-accent' : 'text-faint')} />
                  <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink">
                    {v.label}
                    {v.username ? ` · ${v.username}` : ''}
                  </span>
                  {v.hasCookie && (
                    <span title={t('tok.cookieLinked')} className="shrink-0">
                      <ShieldCheck className="size-3.5 text-ok" />
                    </span>
                  )}
                  {v.hasFingerprint && (
                    <span title={t('tok.fpLinked')} className="shrink-0">
                      <KeyRound className="size-3.5 text-accent" />
                    </span>
                  )}
                  {v.hasSession && (
                    <span title={t('tok.sessionLinked')} className="shrink-0">
                      <PlugZap className="size-3.5 text-ok" />
                    </span>
                  )}
                </button>
                {v.hasSession && (
                  <button
                    type="button"
                    className="shrink-0 rounded-md p-1.5 text-faint transition hover:bg-accent/10 hover:text-accent disabled:opacity-50"
                    title={t('tok.reconnect')}
                    disabled={reconnecting === v.id}
                    onClick={() => reconnect(v)}
                  >
                    <RefreshCw className={cx('size-3.5', reconnecting === v.id && 'animate-spin')} />
                  </button>
                )}
                <button
                  type="button"
                  className="shrink-0 rounded-md p-1.5 text-faint transition hover:bg-danger/10 hover:text-danger"
                  title={t('tok.delete')}
                  onClick={() => removeAccount(v)}
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[12px] text-faint">{t('tok.none')}</p>
        )
      ) : (
        <input
          className="input font-mono"
          type="password"
          placeholder={t('tok.pasteField')}
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
      )}

      <button
        className="btn-quiet w-full"
        disabled={working || (mode === 'vault' ? !vaultId : !token.trim())}
        onClick={() => (mode === 'vault' ? onConnect({ vaultId }) : onConnect({ token: token.trim() }))}
      >
        <Plug className="size-4" /> {t('tok.use')}
      </button>
    </div>
  )
}

export function TokenWarning(): ReactNode {
  const { t } = useApp()
  return (
    <div className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-[12px] leading-relaxed text-danger">
      {t('tok.warn')}
    </div>
  )
}
