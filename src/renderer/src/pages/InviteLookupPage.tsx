import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Link2, Search, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox } from '../components/ui'
import type { IlState } from '@shared/invitelookup'

const EMPTY: IlState = { loading: false, error: null, result: null, logs: [] }

export function InviteLookupPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<IlState>(EMPTY)
  const [code, setCode] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.invitelookup.getState().then(setState)
    return window.invitelookup.onEvent(setState)
  }, [])

  const r = state.result
  const go = (): void => {
    if (code.trim()) void window.invitelookup.lookup(code.trim())
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Link2 className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.invitelookup.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('il.subtitle')}</p>
        </div>
      </header>

      <Card className="space-y-4">
        <SectionTitle title={t('il.lookupTitle')} hint={t('il.lookupHint')} />
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <Field label={t('il.code')}>
            <input
              className="input"
              placeholder="discord.gg/xxxxxx"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && go()}
            />
          </Field>
          <div className="flex items-end">
            <button className="btn-primary inline-flex items-center gap-2" disabled={!code.trim() || state.loading} onClick={go}>
              <Search className="size-4" /> {state.loading ? t('il.looking') : t('il.lookup')}
            </button>
          </div>
        </div>
        {state.error && <p className="text-[12px] text-rose-400">{state.error}</p>}

        {r && (
          <div className="overflow-hidden rounded-xl border border-line/10 bg-base/40">
            <div className="flex items-center gap-3 p-4">
              {r.iconUrl ? (
                <img src={r.iconUrl} className="size-14 rounded-2xl object-cover" />
              ) : (
                <div className="grid size-14 place-items-center rounded-2xl bg-raised text-muted">?</div>
              )}
              <div className="min-w-0">
                <div className="truncate text-[17px] font-bold text-ink">{r.serverName}</div>
                <div className="font-mono text-[11px] text-faint">{r.serverId}</div>
                {r.serverTag && <span className="mt-1 inline-block rounded bg-accent/20 px-1.5 py-0.5 text-[11px] text-accent">{r.serverTag}</span>}
              </div>
            </div>
            {r.description && <p className="px-4 pb-2 text-[13px] text-muted">{r.description}</p>}
            <div className="grid grid-cols-2 gap-px bg-line/10 text-[12.5px] sm:grid-cols-3">
              <Stat label={t('il.members')} value={r.memberCount.toLocaleString()} />
              <Stat label={t('il.online')} value={r.onlineCount.toLocaleString()} />
              <Stat label={t('il.boosts')} value={`${r.boostCount} (niv. ${r.boostTier})`} />
              <Stat label={t('il.verification')} value={r.verificationLevel} />
              <Stat label={t('il.channel')} value={r.channelName ? `#${r.channelName}` : '?'} />
              <Stat label={t('il.inviter')} value={r.inviterTag ?? '?'} />
            </div>
            {r.expiresAt && (
              <div className="border-t border-line/10 px-4 py-2 text-[12px] text-muted">
                {t('il.expires')} : {new Date(r.expiresAt).toLocaleString()}
              </div>
            )}
            {r.features.length > 0 && (
              <div className="border-t border-line/10 px-4 py-2">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-faint">{t('il.features')}</div>
                <div className="mt-1 font-mono text-[11px] leading-relaxed text-muted">{r.features.join(', ')}</div>
              </div>
            )}
          </div>
        )}
      </Card>

      <ConsoleBox
        title={t('il.log')}
        scrollRef={logRef}
        actions={
          <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.invitelookup.clearLog().then(setState)}>
            <Trash2 className="size-3" /> {t('il.clear')}
          </button>
        }
      >
        {state.logs.length === 0 ? (
          <span className="text-faint">{t('il.logEmpty')}</span>
        ) : (
          state.logs.map((l, i) => (
            <div key={i} className={cx(l.level === 'error' && 'text-rose-400', l.level === 'warn' && 'text-amber-400', l.level === 'love' && 'text-accent')}>
              <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
              {l.text}
            </div>
          ))
        )}
      </ConsoleBox>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }): ReactNode {
  return (
    <div className="bg-base/40 px-4 py-2.5">
      <div className="text-[11px] uppercase tracking-wide text-faint">{label}</div>
      <div className="mt-0.5 truncate font-medium text-ink">{value}</div>
    </div>
  )
}
