import { useEffect, useState, type ReactNode } from 'react'
import { useApp } from '../lib/store'
import type { BhState } from '@shared/bots'
import type { BotModuleId } from '@shared/botmodules'

/** Says on a module page which bots were switched off from the Bot Hub. */
export function HeldBots({ module }: { module: BotModuleId }): ReactNode {
  const { t, navigate } = useApp()
  const [state, setState] = useState<BhState | null>(null)
  useEffect(() => {
    void window.bothub.getState().then(setState)
    return window.bothub.onEvent(setState)
  }, [])
  const names = state?.bots.filter((b) => state.modules[b.id]?.some((m) => m.id === module && m.held)).map((b) => b.label) ?? []
  if (!names.length) return null
  return (
    <div className="panel flex flex-wrap items-center justify-between gap-2 border border-warn/30 p-3 text-[12.5px] text-warn">
      <span className="min-w-0">{t('bh.held', { names: names.join(', ') })}</span>
      <button className="btn-ghost" onClick={() => navigate('bothub')}>
        {t('bh.held.open')}
      </button>
    </div>
  )
}
