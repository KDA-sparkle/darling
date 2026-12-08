import type { ReactNode } from 'react'
import { Construction } from 'lucide-react'
import { useApp } from '../lib/store'
import { ModuleIcon } from '../components/ModuleIcon'
import type { ModuleMeta } from '@shared/modules'

export function ModulePlaceholder({ meta }: { meta: ModuleMeta }): ReactNode {
  const { t } = useApp()
  return (
    <div className="space-y-6">
      <header className="flex items-center gap-3">
        <span
          className="grid size-11 shrink-0 place-items-center rounded-xl text-white"
          style={{ background: 'linear-gradient(135deg, rgb(var(--accent)), rgb(var(--accent-2)))' }}
        >
          <ModuleIcon name={meta.icon} className="size-6" />
        </span>
        <div>
          <h1 className="text-[22px] font-bold text-ink">{t(meta.nameKey)}</h1>
          <p className="text-[12.5px] text-muted">{t(meta.descKey)}</p>
        </div>
      </header>

      <div className="panel flex flex-col items-center gap-3 p-10 text-center">
        <span className="grid size-14 place-items-center rounded-2xl border border-line/10 bg-white/[0.03] text-accent">
          <Construction className="size-7" />
        </span>
        <h2 className="text-[16px] font-semibold text-ink">{t('page.soon.title')}</h2>
        <p className="max-w-md text-[13px] leading-relaxed text-muted">
          {t('page.soon.body', { origin: meta.origin })}
        </p>
      </div>
    </div>
  )
}
