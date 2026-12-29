import { useState, type ReactNode } from 'react'
import { ChevronUp, SlidersHorizontal } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { setFocusBot } from '../lib/focusBot'
import { Toggle } from './ui'
import { ModuleIcon } from './ModuleIcon'
import { TtsBotCard } from './TtsBotCard'
import { MODULE_BY_ID } from '@shared/modules'
import type { BotModule, BotModuleId, BotModuleStatus } from '@shared/botmodules'

const TONE: Record<BotModuleStatus, { dot: string; text: string }> = {
  off: { dot: 'bg-faint', text: 'text-faint' },
  connecting: { dot: 'bg-warn animate-pulse', text: 'text-warn' },
  active: { dot: 'bg-ok', text: 'text-ok' },
  setup: { dot: 'bg-warn', text: 'text-warn' },
  error: { dot: 'bg-danger', text: 'text-danger' }
}

/** What a folded card shows: the modules that are switched on, coloured by state. */
export function ModuleChips({ modules }: { modules: BotModule[] }): ReactNode {
  const { t } = useApp()
  const on = modules.filter((m) => m.on)
  if (!on.length) return <span className="text-[11.5px] text-faint">{t('bh.modules.none')}</span>
  return (
    <>
      {on.map((m) => (
        <span key={m.id} className="chip flex items-center gap-1.5 text-[11px]" title={t(`bh.status.${m.status}`)}>
          <span className={cx('size-2 rounded-full', TONE[m.status].dot)} />
          {t(`bh.m.${m.id}`)}
          {m.status !== 'active' && <span className={TONE[m.status].text}>· {t(`bh.status.${m.status}`)}</span>}
        </span>
      ))}
    </>
  )
}

export function ModuleList({ botId, botName, modules }: { botId: string; botName: string; modules: BotModule[] }): ReactNode {
  const { t, navigate } = useApp()
  const [tts, setTts] = useState(false)

  const configure = (id: BotModuleId): void => {
    if (id === 'ttsbot') return setTts((v) => !v)
    if (id === 'servermod') return void window.servermod.setBot(botId).then(() => navigate('servermod'))
    setFocusBot(botId)
    navigate(id)
  }

  return (
    <ul className="divide-y divide-line/[0.08]">
      {modules.map((m) => {
        const name = t(`bh.m.${m.id}`)
        const open = m.id === 'ttsbot' && tts
        return (
          <li key={m.id}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
              <span className="glyph-tile size-9 shrink-0">
                <ModuleIcon name={MODULE_BY_ID[m.id].icon} className="size-[18px]" />
              </span>
              <div className="min-w-[180px] flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-[13px] font-semibold text-ink">{name}</span>
                  <span className={cx('text-[11.5px] font-medium', TONE[m.status].text)}>{t(`bh.status.${m.status}`)}</span>
                </div>
                <div className="text-[11.5px] text-muted">{t(`bh.m.${m.id}.desc`)}</div>
                {m.note && <div className={cx('break-words text-[11.5px]', TONE[m.status].text)}>{t(m.note)}</div>}
              </div>
              <div className="ml-auto flex items-center gap-2.5">
                <button
                  className="btn-quiet min-h-9 text-[12px]"
                  onClick={() => configure(m.id)}
                  aria-label={`${t('bh.configure')} · ${name} · ${botName}`}
                  aria-expanded={m.id === 'ttsbot' ? tts : undefined}
                >
                  {open ? <ChevronUp className="size-4" /> : <SlidersHorizontal className="size-4" />}
                  {t(open ? 'bh.close' : 'bh.configure')}
                </button>
                <Toggle on={m.on} onChange={(v) => void window.bothub.setModule(m.id, botId, v)} label={`${name} · ${botName}`} />
              </div>
            </div>
            {open && (
              <div className="pb-4">
                <TtsBotCard botId={botId} on={m.on} />
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
