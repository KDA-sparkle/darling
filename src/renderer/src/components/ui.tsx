import type { ReactNode } from 'react'
import { cx } from '../lib/format'
import { GlitchText } from './YandereFX'

/**
 * Consistent page header used by every module: gradient glyph tile, glitch-aware
 * title, subtitle, and an optional actions slot on the right.
 */
export function PageHeader({
  icon,
  title,
  subtitle,
  actions
}: {
  icon: ReactNode
  title: string
  subtitle?: string
  actions?: ReactNode
}): ReactNode {
  return (
    <header className="flex items-center gap-4">
      <span className="glyph-tile size-14 shrink-0">{icon}</span>
      <div className="min-w-0 flex-1">
        <h1 className="neon-text text-[26px] font-bold leading-tight">
          <GlitchText>{title}</GlitchText>
        </h1>
        {subtitle && <p className="mt-1 text-[13.5px] leading-relaxed text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  )
}

/** A friendly centered empty/placeholder state. */
export function EmptyState({ icon, text }: { icon?: ReactNode; text: string }): ReactNode {
  return (
    <div className="flex flex-col items-center gap-4 px-6 py-16 text-center">
      {icon && (
        <span className="grid size-14 place-items-center rounded-2xl bg-accent/10 text-accent/70 ring-1 ring-accent/15">
          {icon}
        </span>
      )}
      <p className="max-w-sm text-[13.5px] leading-relaxed text-muted">{text}</p>
    </div>
  )
}

/** Labeled form field with an optional hint, readable spacing. */
export function Field({
  label,
  hint,
  children
}: {
  label: string
  hint?: string
  children: ReactNode
}): ReactNode {
  return (
    <label className="block space-y-1.5">
      <span className="block text-[12.5px] font-medium text-ink">{label}</span>
      {children}
      {hint && <span className="block text-[11.5px] leading-relaxed text-faint">{hint}</span>}
    </label>
  )
}

/** A scrollable monospace console panel with a title. */
export function ConsoleBox({
  title,
  actions,
  heightClass = 'h-48',
  children,
  scrollRef
}: {
  title: string
  actions?: ReactNode
  heightClass?: string
  children: ReactNode
  scrollRef?: React.Ref<HTMLDivElement>
}): ReactNode {
  return (
    <Card>
      <div className="mb-3 flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">{title}</span>
        {actions}
      </div>
      <div
        ref={scrollRef}
        className={cx(
          'overflow-y-auto rounded-lg border border-line/[0.06] bg-black/35 p-4 font-mono text-[11.5px] leading-[1.7]',
          heightClass
        )}
      >
        {children}
      </div>
    </Card>
  )
}

export function Card({
  className,
  children
}: {
  className?: string
  children: ReactNode
}): ReactNode {
  return <div className={cx('panel p-6', className)}>{children}</div>
}

export function SectionTitle({
  title,
  hint
}: {
  title: string
  hint?: string
}): ReactNode {
  return (
    <div className="mb-4">
      <h2 className="text-[15.5px] font-semibold text-ink">{title}</h2>
      {hint && <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{hint}</p>}
    </div>
  )
}

export function Row({
  label,
  hint,
  children
}: {
  label: string
  hint?: string
  children: ReactNode
}): ReactNode {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-ink">{label}</div>
        {hint && <div className="text-[11.5px] text-muted">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

export function Toggle({
  on,
  onChange,
  label
}: {
  on: boolean
  onChange: (v: boolean) => void
  label?: string
}): ReactNode {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={cx(
        'relative h-6 w-11 shrink-0 rounded-full border transition-colors',
        on ? 'border-accent/50 bg-accent/80' : 'border-line/15 bg-raised'
      )}
    >
      <span
        className={cx(
          'absolute top-1 size-4 rounded-full bg-white shadow transition-all',
          on ? 'left-6' : 'left-1'
        )}
      />
    </button>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  wrap = true
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  /** Let the pills wrap onto several lines instead of overflowing (default). */
  wrap?: boolean
}): ReactNode {
  return (
    <div
      className={cx(
        'inline-flex max-w-full items-center rounded-xl border border-line/15 bg-base/50 p-1 shadow-inner shadow-black/20',
        wrap && 'flex-wrap gap-1'
      )}
    >
      {options.map((o) => {
        const active = value === o.value
        return (
          <button
            key={o.value}
            onClick={() => onChange(o.value)}
            aria-pressed={active}
            className={cx(
              'rounded-lg px-3.5 py-1.5 text-[12.5px] font-semibold leading-none transition-all duration-150 active:scale-[0.97]',
              active
                ? 'bg-accent text-white shadow-[0_3px_10px_-3px_rgb(var(--accent)/0.65)] ring-1 ring-inset ring-white/15'
                : 'text-muted hover:bg-raised/70 hover:text-ink'
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
