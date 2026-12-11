import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { Copy, Wallet } from 'lucide-react'
import { useApp } from '../lib/store'
import { Card, SectionTitle, Field } from '../components/ui'
import type { PayConfig, PayState } from '@shared/payments'

const EMPTY: PayState = { config: { paypal: '', cashapp: '', litecoin: '', venmo: '' } }

function buildInstructions(c: PayConfig, t: (k: string) => string): string {
  const methods: string[] = []
  if (c.paypal) methods.push(`PayPal : ${c.paypal}`)
  if (c.cashapp) methods.push(`CashApp : ${c.cashapp}`)
  if (c.litecoin) methods.push(`Litecoin : ${c.litecoin}`)
  if (c.venmo) methods.push(`Venmo : ${c.venmo}`)
  if (!methods.length) return t('pay.empty')
  return `${t('pay.header')}\n\n${methods.join('\n')}`
}

export function PaymentsPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<PayState>(EMPTY)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    void window.payments.getState().then(setState)
    return window.payments.onEvent(setState)
  }, [])

  const c = state.config
  const set = (patch: Partial<PayConfig>): void => void window.payments.setConfig(patch).then(setState)
  const preview = buildInstructions(c, t)

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(preview)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* noop */
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Wallet className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.payments.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('pay.subtitle')}</p>
        </div>
      </header>

      <Card className="space-y-4">
        <SectionTitle title={t('pay.methodsTitle')} hint={t('pay.methodsHint')} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="PayPal">
            <input className="input" placeholder="email@exemple.com" value={c.paypal} onChange={(e) => set({ paypal: e.target.value })} />
          </Field>
          <Field label="CashApp">
            <input className="input" placeholder="$cashtag" value={c.cashapp} onChange={(e) => set({ cashapp: e.target.value })} />
          </Field>
          <Field label="Litecoin">
            <input className="input" placeholder="L..." value={c.litecoin} onChange={(e) => set({ litecoin: e.target.value })} />
          </Field>
          <Field label="Venmo">
            <input className="input" placeholder="@handle" value={c.venmo} onChange={(e) => set({ venmo: e.target.value })} />
          </Field>
        </div>
      </Card>

      <Card className="space-y-3">
        <div className="flex items-center justify-between">
          <SectionTitle title={t('pay.previewTitle')} />
          <button className="btn-quiet inline-flex items-center gap-2" onClick={copy}>
            <Copy className="size-4" /> {copied ? t('pay.copied') : t('pay.copy')}
          </button>
        </div>
        <pre className="whitespace-pre-wrap rounded-lg bg-black/30 p-4 font-mono text-[12.5px] leading-relaxed text-ink/90">{preview}</pre>
      </Card>
    </div>
  )
}
