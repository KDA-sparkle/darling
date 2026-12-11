import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Coins, Search, Trash2, Settings as SettingsIcon } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox } from '../components/ui'
import type { CxState } from '@shared/cryptotx'

const EMPTY: CxState = { hasToken: false, result: null, checking: false, logs: [] }

export function CryptoTxPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<CxState>(EMPTY)
  const [txid, setTxid] = useState('')
  const [token, setToken] = useState('')
  const [showSettings, setShowSettings] = useState(false)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.cryptotx.getState().then(setState)
    return window.cryptotx.onEvent(setState)
  }, [])

  const r = state.result

  const saveToken = (): void => {
    void window.cryptotx.setToken(token.trim()).then((s) => {
      setState(s)
      setToken('')
    })
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Coins className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.cryptotx.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('cx.subtitle')}</p>
        </div>
        <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[12px]" onClick={() => setShowSettings((v) => !v)}>
          <SettingsIcon className="size-4" /> {t('cx.settings')}
        </button>
      </header>

      {showSettings && (
        <Card className="space-y-3">
          <SectionTitle title={t('cx.tokenTitle')} hint={t('cx.tokenHint')} />
          <Field label={t('cx.token')}>
            <input className="input" type="password" placeholder={state.hasToken ? '••••••••••••' : 'BlockCypher token'} value={token} onChange={(e) => setToken(e.target.value)} />
          </Field>
          <div className="flex items-center gap-2">
            <button className="btn-primary" onClick={saveToken}>
              {t('cx.saveToken')}
            </button>
            <span className={cx('text-[12px]', state.hasToken ? 'text-emerald-400' : 'text-faint')}>
              {state.hasToken ? t('cx.tokenSet') : t('cx.tokenMissing')}
            </span>
          </div>
        </Card>
      )}

      <Card className="space-y-4">
        <SectionTitle title={t('cx.checkTitle')} hint={t('cx.checkHint')} />
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <Field label={t('cx.txid')}>
            <input className="input font-mono text-[12px]" placeholder="0x… / hash" value={txid} onChange={(e) => setTxid(e.target.value)} />
          </Field>
          <div className="flex items-end">
            <button className="btn-primary inline-flex items-center gap-2" disabled={!txid.trim() || state.checking} onClick={() => void window.cryptotx.check(txid.trim())}>
              <Search className="size-4" /> {state.checking ? t('cx.checking') : t('cx.check')}
            </button>
          </div>
        </div>
        {r && (
          <div className="rounded-lg border border-emerald-400/30 bg-emerald-500/5 p-4 text-[13px]">
            <div className="font-semibold text-ink">{r.coin}</div>
            <dl className="mt-2 space-y-1 text-[12.5px] text-muted">
              <div className="flex justify-between gap-4"><dt className="text-faint">{t('cx.status')}</dt><dd className="text-right">{r.status}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-faint">{t('cx.from')}</dt><dd className="truncate text-right font-mono text-[11.5px]">{r.from}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-faint">{t('cx.amount')}</dt><dd className="text-right">{r.amount} {r.coin}</dd></div>
            </dl>
          </div>
        )}
      </Card>

      <ConsoleBox
        title={t('cx.log')}
        scrollRef={logRef}
        actions={
          <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.cryptotx.clearLog().then(setState)}>
            <Trash2 className="size-3" /> {t('cx.clear')}
          </button>
        }
      >
        {state.logs.length === 0 ? (
          <span className="text-faint">{t('cx.logEmpty')}</span>
        ) : (
          state.logs.map((l, i) => (
            <div key={i} className={cx(l.level === 'error' && 'text-rose-400', l.level === 'warn' && 'text-amber-400', l.level === 'ok' && 'text-emerald-400')}>
              <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
              {l.text}
            </div>
          ))
        )}
      </ConsoleBox>
    </div>
  )
}
