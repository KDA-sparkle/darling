import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { Minus, Square, Copy, X, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { cx } from '../lib/format'
import { useApp } from '../lib/store'
import { GlitchText } from './YandereFX'
import appIcon from '../assets/app-icon.png'
import secretIconSrc from '../assets/secret.gif'
import secret500kSrc from '../assets/secret500k.jpg'

function WindowButtons(): ReactNode {
  const { t } = useApp()
  const [max, setMax] = useState(false)
  useEffect(() => {
    window.api.window.isMaximized().then(setMax)
    return window.api.window.onMaximizedChanged(setMax)
  }, [])
  const base = 'no-drag grid h-full w-[46px] place-items-center text-muted transition-colors'
  return (
    <div className="no-drag ml-1 flex h-full items-stretch">
      <button className={cx(base, 'hover:bg-white/[0.07] hover:text-ink')} title={t('win.min')} onClick={() => window.api.window.minimize()}>
        <Minus className="size-4" />
      </button>
      <button
        className={cx(base, 'hover:bg-white/[0.07] hover:text-ink')}
        title={t(max ? 'win.restore' : 'win.max')}
        onClick={() => window.api.window.maximizeToggle()}
      >
        {max ? <Copy className="size-3.5 -scale-x-100" /> : <Square className="size-3.5" />}
      </button>
      <button className={cx(base, 'hover:bg-danger hover:text-white')} title={t('win.close')} onClick={() => window.api.window.close()}>
        <X className="size-4" />
      </button>
    </div>
  )
}

export function TitleBar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }): ReactNode {
  const { t, yandere, info, settings } = useApp()
  // Rare easter-egg skins swap the app icon: the 1-in-a-billion animated one,
  // or the 1-in-500k portrait. 'none' keeps the normal icon.
  const iconSrc = settings.secretSkin === 's1b' ? secretIconSrc : settings.secretSkin === 's500k' ? secret500kSrc : appIcon
  return (
    <header className="drag relative z-20 flex h-10 shrink-0 items-center gap-2 border-b border-line/10 bg-surface/70 pl-2 backdrop-blur">
      <button
        className="no-drag grid size-7 place-items-center rounded-md text-faint hover:bg-white/[0.06] hover:text-ink"
        title={t(collapsed ? 'side.expand' : 'side.collapse')}
        onClick={onToggle}
      >
        {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
      </button>
      <img
        src={iconSrc}
        alt=""
        className={cx(
          'size-6 rounded-md object-cover ring-1 ring-accent/40',
          yandere && 'animate-heartbeat shadow-[0_0_10px_-1px_rgb(225_29_72/0.7)]'
        )}
      />
      <span className="text-[12.5px] font-semibold tracking-wide text-ink">
        <GlitchText>{t('app.name')}</GlitchText>
        <span className="ml-1.5 font-normal text-faint">v{info.version}</span>
      </span>
      <span className="ml-auto" />
      <WindowButtons />
      <span className="yan-titledrip" aria-hidden />
    </header>
  )
}
