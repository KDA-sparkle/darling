import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Power, Search, Trash2, UserSearch } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox, EmptyState } from '../components/ui'
import type { UsState } from '@shared/usersearch'

const EMPTY: UsState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  result: null,
  searching: false,
  logs: []
}

const LINK_STYLE: Record<UsState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function UserSearchPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<UsState>(EMPTY)
  const [userId, setUserId] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.usersearch.getState().then(setState)
    return window.usersearch.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const r = state.result
  const accent = r?.accentColor || r?.themeColors?.[0] || 'rgb(var(--accent))'

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <UserSearch className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.usersearch.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('us.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`us.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<UserSearch className="size-6" />} text={t('us.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('us.connTitle')} hint={t('us.connHint')} />
            <Field label={t('us.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.usersearch.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('us.accountPlaceholder')}</option>
                {state.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                    {a.username ? ` (${a.username})` : ''}
                  </option>
                ))}
              </select>
            </Field>
            <div className="flex items-center gap-3">
              {online ? (
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.usersearch.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('us.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.usersearch.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('us.connecting') : t('us.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className={cx('space-y-4', !online && 'pointer-events-none opacity-50')}>
            <SectionTitle title={t('us.searchTitle')} hint={t('us.searchHint')} />
            <div className="grid grid-cols-[1fr_auto] gap-3">
              <Field label={t('us.userId')}>
                <input
                  className="input"
                  placeholder="1234567890123456789"
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && userId.trim() && void window.usersearch.search(userId.trim())}
                />
              </Field>
              <div className="flex items-end">
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!userId.trim() || state.searching}
                  onClick={() => void window.usersearch.search(userId.trim())}
                >
                  <Search className="size-4" /> {state.searching ? t('us.searching') : t('us.search')}
                </button>
              </div>
            </div>

            {r ? (
              <div className="overflow-hidden rounded-xl border border-line/10 bg-base/40">
                <div
                  className="h-24 bg-cover bg-center"
                  style={r.bannerUrl ? { backgroundImage: `url('${r.bannerUrl}')` } : { background: accent }}
                />
                <div className="px-4 pb-4">
                  <div className="-mt-9 flex items-end gap-3">
                    {r.avatarUrl ? (
                      <img src={r.avatarUrl} className="size-[72px] rounded-full border-4 border-base object-cover" />
                    ) : (
                      <div className="size-[72px] rounded-full border-4 border-base bg-raised" />
                    )}
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <span className="text-[18px] font-bold text-ink">{r.displayName || r.username || r.userId}</span>
                    {r.bot && <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-bold text-white">{t('us.bot')}</span>}
                  </div>
                  {r.displayName && r.username && <div className="text-[13px] text-muted">{r.username}</div>}
                  {r.pronouns && <div className="mt-1 text-[12px] text-muted">{r.pronouns}</div>}
                  {r.badges.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {r.badges.filter((b) => b.url).map((b, i) => (
                        <img key={i} src={b.url} title={b.description} className="size-6" />
                      ))}
                    </div>
                  )}
                  {r.bio && (
                    <div className="mt-3 whitespace-pre-wrap rounded-lg bg-black/20 p-3 text-[13px] leading-relaxed text-ink/90">{r.bio}</div>
                  )}
                  {r.createdAt && (
                    <div className="mt-3 border-t border-line/10 pt-3 text-[12px]">
                      <span className="text-faint">{t('us.created')} : </span>
                      {new Date(r.createdAt).toLocaleDateString(undefined, { day: '2-digit', month: 'long', year: 'numeric' })}
                    </div>
                  )}
                  <div className="mt-2 font-mono text-[11px] text-faint">{r.userId}</div>
                </div>
              </div>
            ) : (
              <p className="text-[12px] text-faint">{t('us.noResult')}</p>
            )}
          </Card>

          <ConsoleBox
            title={t('us.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.usersearch.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('us.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('us.logEmpty')}</span>
            ) : (
              state.logs.map((l, i) => (
                <div key={i} className={cx(l.level === 'error' && 'text-rose-400', l.level === 'warn' && 'text-amber-400', l.level === 'love' && 'text-accent')}>
                  <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
                  {l.text}
                </div>
              ))
            )}
          </ConsoleBox>
        </>
      )}
    </div>
  )
}
