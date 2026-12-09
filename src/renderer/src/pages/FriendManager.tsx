import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { Search, RefreshCw, UserMinus, Check, X, LogOut, Ban, Contact as ContactIcon, ShieldAlert } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Segmented, EmptyState } from '../components/ui'
import { FR_TABS, type FrRelation, type FrState, type FrType } from '@shared/friendmgr'
import type { VaultEntryMeta } from '@shared/ipc'

const EMPTY: FrState = { accountId: null, link: 'offline', error: null, relations: [] }

export function FriendManager(): ReactNode {
  const { t } = useApp()
  const [accounts, setAccounts] = useState<VaultEntryMeta[]>([])
  const [accountId, setAccountId] = useState<string>('')
  const [state, setState] = useState<FrState>(EMPTY)
  const [tab, setTab] = useState<FrType>('friend')
  const [query, setQuery] = useState('')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void window.api.vault.list().then((list) => {
      setAccounts(list)
      setAccountId((cur) => cur || list[0]?.id || '')
    })
  }, [])

  useEffect(() => {
    const off = window.friendmgr.onEvent((s) => {
      if (s.accountId === accountId) setState(s)
    })
    return off
  }, [accountId])

  useEffect(() => {
    setState(EMPTY)
    setSel(new Set())
  }, [accountId])

  const load = async (): Promise<void> => {
    if (!accountId) return
    setBusy(true)
    try {
      setState(await window.friendmgr.load(accountId))
      setSel(new Set())
    } finally {
      setBusy(false)
    }
  }

  const counts = useMemo(() => {
    const c: Record<FrType, number> = { friend: 0, incoming: 0, outgoing: 0, blocked: 0 }
    for (const r of state.relations) c[r.type]++
    return c
  }, [state.relations])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return state.relations
      .filter((r) => r.type === tab)
      .filter((r) => !q || r.username.toLowerCase().includes(q) || (r.globalName ?? '').toLowerCase().includes(q))
      .sort((a, b) => (a.globalName ?? a.username).localeCompare(b.globalName ?? b.username))
  }, [state.relations, tab, query])

  const ready = state.link === 'ready'

  const remove = async (ids: string[]): Promise<void> => {
    if (!ids.length) return
    setBusy(true)
    try {
      setState(await window.friendmgr.remove(accountId, ids))
      setSel(new Set())
    } finally {
      setBusy(false)
    }
  }
  const accept = async (id: string): Promise<void> => {
    setBusy(true)
    try {
      setState(await window.friendmgr.accept(accountId, id))
    } finally {
      setBusy(false)
    }
  }

  const toggle = (id: string): void =>
    setSel((cur) => {
      const n = new Set(cur)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const allSel = shown.length > 0 && shown.every((r) => sel.has(r.id))
  const toggleAll = (): void => setSel(allSel ? new Set() : new Set(shown.map((r) => r.id)))

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-bold text-ink">{t('mod.friendmgr.name')}</h1>
        <p className="mt-1 text-[13px] text-muted">{t('fr.subtitle')}</p>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="min-w-[180px] rounded-lg border border-line/20 bg-raised/50 px-3 py-2 text-[13px] text-ink outline-none focus:border-accent/40"
          >
            {accounts.length === 0 && <option value="">{t('fr.noAccounts')}</option>}
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
                {a.username ? ` (@${a.username})` : ''}
              </option>
            ))}
          </select>

          {ready && <span className="chip border-ok/30 bg-ok/10 text-ok">{t('fr.total', { n: state.relations.length })}</span>}

          <button className="btn-primary ml-auto" onClick={load} disabled={busy || !accountId}>
            <RefreshCw className={cx('size-4', busy && state.link === 'loading' && 'animate-spin')} />
            {ready ? t('fr.reload') : t('fr.load')}
          </button>
        </div>
        {state.error && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-danger/25 bg-danger/[0.07] px-3 py-2 text-[12.5px] text-danger">
            <ShieldAlert className="size-4" /> {state.error}
          </div>
        )}
        {!ready && !state.error && <p className="mt-3 text-[12px] text-faint">{t('fr.loadHint')}</p>}
      </Card>

      {ready && (
        <Card>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <Segmented
              value={tab}
              onChange={(v) => {
                setTab(v as FrType)
                setSel(new Set())
              }}
              options={FR_TABS.map((k) => ({ value: k, label: `${t(`fr.tab.${k}`)} (${counts[k]})` }))}
            />
            <div className="ml-auto flex items-center gap-2 rounded-lg border border-line/15 bg-raised/40 px-2.5 py-1.5">
              <Search className="size-3.5 text-faint" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('fr.search')}
                className="w-[150px] bg-transparent text-[12.5px] text-ink outline-none placeholder:text-faint"
              />
            </div>
          </div>

          {shown.length === 0 ? (
            <EmptyState icon={<ContactIcon className="size-6" />} text={t('fr.empty')} />
          ) : (
            <>
              {tab === 'friend' && (
                <div className="mb-2 flex items-center justify-between px-1">
                  <button className="text-[12px] text-muted hover:text-ink" onClick={toggleAll}>
                    {allSel ? t('fr.selectNone') : t('fr.selectAll')}
                  </button>
                  <span className="text-[12px] text-faint">{t('fr.selected', { n: sel.size })}</span>
                </div>
              )}

              <div className="max-h-[52vh] space-y-1 overflow-y-auto pr-1">
                {shown.map((r) => (
                  <Row
                    key={r.id}
                    r={r}
                    tab={tab}
                    selected={sel.has(r.id)}
                    busy={busy}
                    onToggle={() => toggle(r.id)}
                    onAccept={() => accept(r.id)}
                    onRemove={() => remove([r.id])}
                    t={t}
                  />
                ))}
              </div>

              {tab === 'friend' && (
                <div className="mt-4 flex justify-end border-t border-line/10 pt-3">
                  <button className="btn-primary bg-danger/85 hover:bg-danger" disabled={busy || sel.size === 0} onClick={() => remove([...sel])}>
                    <UserMinus className="size-4" /> {t('fr.removeSelected', { n: sel.size })}
                  </button>
                </div>
              )}
            </>
          )}
        </Card>
      )}
    </div>
  )
}

function Row({
  r,
  tab,
  selected,
  busy,
  onToggle,
  onAccept,
  onRemove,
  t
}: {
  r: FrRelation
  tab: FrType
  selected: boolean
  busy: boolean
  onToggle: () => void
  onAccept: () => void
  onRemove: () => void
  t: (k: string) => string
}): ReactNode {
  return (
    <div
      className={cx(
        'flex items-center gap-3 rounded-lg border px-3 py-2 transition-colors',
        selected ? 'border-danger/40 bg-danger/[0.07]' : 'border-line/10 bg-raised/25 hover:bg-raised/50'
      )}
    >
      {tab === 'friend' && (
        <input type="checkbox" checked={selected} onChange={onToggle} className="size-4 accent-[rgb(var(--danger))]" />
      )}
      {r.avatar ? (
        <img src={r.avatar} alt="" className="size-8 shrink-0 rounded-full object-cover" />
      ) : (
        <span className="size-8 shrink-0 rounded-full bg-white/[0.06]" />
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium text-ink">{r.globalName || r.username}</span>
        <span className="block truncate text-[11px] text-faint">@{r.username}</span>
      </span>

      <div className="flex shrink-0 items-center gap-1.5">
        {tab === 'incoming' && (
          <button className="btn-quiet !py-1" disabled={busy} onClick={onAccept}>
            <Check className="size-3.5" /> {t('fr.accept')}
          </button>
        )}
        {tab === 'incoming' && (
          <button className="btn-ghost grid size-7 place-items-center !px-0 text-danger" disabled={busy} onClick={onRemove} title={t('fr.decline')}>
            <X className="size-4" />
          </button>
        )}
        {tab === 'outgoing' && (
          <button className="btn-quiet !py-1 text-danger" disabled={busy} onClick={onRemove}>
            <LogOut className="size-3.5" /> {t('fr.cancel')}
          </button>
        )}
        {tab === 'blocked' && (
          <button className="btn-quiet !py-1" disabled={busy} onClick={onRemove}>
            <Ban className="size-3.5" /> {t('fr.unblock')}
          </button>
        )}
      </div>
    </div>
  )
}
