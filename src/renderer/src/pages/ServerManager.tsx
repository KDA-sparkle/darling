import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { Search, Plug, Unplug, RefreshCw, LogOut, Crown, Users, ShieldAlert, Check } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Segmented, EmptyState } from '../components/ui'
import type { SmGuild, SmState } from '@shared/servermgr'
import type { VaultEntryMeta } from '@shared/ipc'

type Sort = 'name' | 'joined' | 'members'

const EMPTY: SmState = { accountId: null, link: 'offline', error: null, tag: null, guilds: [] }

export function ServerManager(): ReactNode {
  const { t } = useApp()
  const [accounts, setAccounts] = useState<VaultEntryMeta[]>([])
  const [accountId, setAccountId] = useState<string>('')
  const [state, setState] = useState<SmState>(EMPTY)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('joined')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)

  // load accounts from the vault
  useEffect(() => {
    void window.api.vault.list().then((list) => {
      setAccounts(list)
      setAccountId((cur) => cur || list[0]?.id || '')
    })
  }, [])

  // live state updates for the active account
  useEffect(() => {
    const off = window.servermgr.onEvent((s) => {
      if (s.accountId === accountId) setState(s)
    })
    return off
  }, [accountId])

  // reset view when switching account
  useEffect(() => {
    setState(EMPTY)
    setSel(new Set())
    setConfirm(false)
  }, [accountId])

  const connect = async (): Promise<void> => {
    if (!accountId) return
    setBusy(true)
    try {
      setState(await window.servermgr.connect(accountId))
    } finally {
      setBusy(false)
    }
  }
  const disconnect = async (): Promise<void> => {
    if (!accountId) return
    await window.servermgr.disconnect(accountId)
    setState({ ...EMPTY, accountId })
    setSel(new Set())
  }
  const refresh = async (): Promise<void> => {
    if (!accountId) return
    setState(await window.servermgr.refresh(accountId))
  }
  const leaveSelected = async (): Promise<void> => {
    if (!sel.size) return
    setBusy(true)
    setConfirm(false)
    try {
      const s = await window.servermgr.leave(accountId, [...sel])
      setState(s)
      setSel(new Set())
    } finally {
      setBusy(false)
    }
  }

  // leave the page cleanly
  useEffect(() => {
    return () => {
      if (accountId) void window.servermgr.disconnect(accountId)
    }
  }, [accountId])

  const online = state.link === 'online'

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    let list = state.guilds
    if (q) list = list.filter((g) => g.name.toLowerCase().includes(q))
    const sorted = [...list]
    sorted.sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name)
      if (sort === 'members') return (b.memberCount ?? 0) - (a.memberCount ?? 0)
      return (b.joinedAt ?? 0) - (a.joinedAt ?? 0) // most recent first
    })
    return sorted
  }, [state.guilds, query, sort])

  const toggle = (id: string): void => {
    setSel((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    setConfirm(false)
  }
  const allShownSelected = shown.length > 0 && shown.every((g) => sel.has(g.id) || g.owner)
  const toggleAll = (): void => {
    setSel((cur) => {
      if (allShownSelected) return new Set()
      return new Set(shown.filter((g) => !g.owner).map((g) => g.id))
    })
    setConfirm(false)
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-bold text-ink">{t('mod.servermgr.name')}</h1>
        <p className="mt-1 text-[13px] text-muted">{t('sm.subtitle')}</p>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            disabled={online || state.link === 'connecting'}
            className="min-w-[180px] rounded-lg border border-line/20 bg-raised/50 px-3 py-2 text-[13px] text-ink outline-none focus:border-accent/40 disabled:opacity-60"
          >
            {accounts.length === 0 && <option value="">{t('sm.noAccounts')}</option>}
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
                {a.username ? ` (@${a.username})` : ''}
              </option>
            ))}
          </select>

          <LinkBadge state={state} t={t} />

          <div className="ml-auto flex items-center gap-2">
            {online ? (
              <>
                <button className="btn-quiet" onClick={refresh} disabled={busy}>
                  <RefreshCw className="size-4" /> {t('sm.refresh')}
                </button>
                <button className="btn-quiet" onClick={disconnect} disabled={busy}>
                  <Unplug className="size-4" /> {t('sm.disconnect')}
                </button>
              </>
            ) : (
              <button className="btn-primary" onClick={connect} disabled={busy || !accountId || state.link === 'connecting'}>
                <Plug className="size-4" /> {state.link === 'connecting' ? t('sm.connecting') : t('sm.connect')}
              </button>
            )}
          </div>
        </div>

        {state.error && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-danger/25 bg-danger/[0.07] px-3 py-2 text-[12.5px] text-danger">
            <ShieldAlert className="size-4" /> {state.error}
          </div>
        )}
        {!online && !state.error && (
          <p className="mt-3 text-[12px] text-faint">{t('sm.connectHint')}</p>
        )}
      </Card>

      {online && (
        <Card>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <SectionTitle title={t('sm.servers')} hint={t('sm.count', { n: state.guilds.length })} />
            <div className="ml-auto flex items-center gap-2">
              <div className="flex items-center gap-2 rounded-lg border border-line/15 bg-raised/40 px-2.5 py-1.5">
                <Search className="size-3.5 text-faint" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('sm.search')}
                  className="w-[150px] bg-transparent text-[12.5px] text-ink outline-none placeholder:text-faint"
                />
              </div>
              <Segmented
                value={sort}
                onChange={(v) => setSort(v as Sort)}
                options={[
                  { value: 'joined', label: t('sm.sort.joined') },
                  { value: 'members', label: t('sm.sort.members') },
                  { value: 'name', label: t('sm.sort.name') }
                ]}
              />
            </div>
          </div>

          {shown.length === 0 ? (
            <EmptyState text={t('sm.empty')} />
          ) : (
            <>
              <div className="mb-2 flex items-center justify-between px-1">
                <button className="text-[12px] text-muted hover:text-ink" onClick={toggleAll}>
                  {allShownSelected ? t('sm.selectNone') : t('sm.selectAll')}
                </button>
                <span className="text-[12px] text-faint">{t('sm.selected', { n: sel.size })}</span>
              </div>

              <div className="max-h-[52vh] space-y-1 overflow-y-auto pr-1">
                {shown.map((g) => (
                  <GuildRow key={g.id} g={g} selected={sel.has(g.id)} onToggle={() => toggle(g.id)} t={t} />
                ))}
              </div>

              <div className="mt-4 flex items-center justify-end gap-2 border-t border-line/10 pt-3">
                {confirm ? (
                  <>
                    <span className="mr-auto text-[12.5px] text-warn">{t('sm.confirmText', { n: sel.size })}</span>
                    <button className="btn-quiet" onClick={() => setConfirm(false)} disabled={busy}>
                      {t('sm.cancel')}
                    </button>
                    <button className="btn-primary bg-danger/85 hover:bg-danger" onClick={leaveSelected} disabled={busy}>
                      <Check className="size-4" /> {t('sm.confirmLeave')}
                    </button>
                  </>
                ) : (
                  <button
                    className="btn-primary bg-danger/85 hover:bg-danger"
                    disabled={busy || sel.size === 0}
                    onClick={() => setConfirm(true)}
                  >
                    <LogOut className="size-4" /> {t('sm.leaveSelected', { n: sel.size })}
                  </button>
                )}
              </div>
            </>
          )}
        </Card>
      )}
    </div>
  )
}

function LinkBadge({ state, t }: { state: SmState; t: (k: string) => string }): ReactNode {
  const tone =
    state.link === 'online'
      ? 'border-ok/30 bg-ok/10 text-ok'
      : state.link === 'connecting'
        ? 'border-info/30 bg-info/10 text-info'
        : state.link === 'error'
          ? 'border-danger/30 bg-danger/10 text-danger'
          : 'border-line/20 bg-white/5 text-faint'
  return (
    <span className={cx('chip inline-flex items-center gap-1.5', tone)}>
      <span className={cx('size-1.5 rounded-full', state.link === 'online' ? 'bg-ok animate-pulse' : 'bg-current')} />
      {state.tag ?? t(`sm.link.${state.link}`)}
    </span>
  )
}

function GuildRow({
  g,
  selected,
  onToggle,
  t
}: {
  g: SmGuild
  selected: boolean
  onToggle: () => void
  t: (k: string, v?: Record<string, string | number>) => string
}): ReactNode {
  return (
    <label
      className={cx(
        'flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 transition-colors',
        selected ? 'border-danger/40 bg-danger/[0.07]' : 'border-line/10 bg-raised/25 hover:bg-raised/50',
        g.owner && 'cursor-not-allowed opacity-70'
      )}
    >
      <input
        type="checkbox"
        checked={selected}
        disabled={g.owner}
        onChange={onToggle}
        className="size-4 accent-[rgb(var(--danger))]"
      />
      {g.icon ? (
        <img src={g.icon} alt="" className="size-8 shrink-0 rounded-full object-cover" />
      ) : (
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/[0.06] text-[11px] font-semibold text-faint">
          {g.name.slice(0, 2).toUpperCase()}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[13px] font-medium text-ink">{g.name}</span>
          {g.owner && (
            <span className="chip inline-flex items-center gap-1 border-accent/30 bg-accent/10 text-accent">
              <Crown className="size-3" /> {t('sm.owner')}
            </span>
          )}
        </span>
        <span className="mt-0.5 flex items-center gap-3 text-[11px] text-faint">
          {g.memberCount != null && (
            <span className="inline-flex items-center gap-1">
              <Users className="size-3" /> {g.memberCount.toLocaleString()}
            </span>
          )}
          {g.joinedAt && <span>{t('sm.joinedOn', { d: new Date(g.joinedAt).toLocaleDateString() })}</span>}
        </span>
      </span>
    </label>
  )
}
