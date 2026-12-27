import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Provenance } from '@tracker-shared/schemas'
import type { UrgencyBucket } from '@tracker-shared/quests'
import { formatCountdown } from '@tracker-shared/time'
import { useApp } from '../lib/store'
import { Icon, type IconName } from './Icons'

export function cx(...c: (string | false | null | undefined)[]): string {
  return c.filter(Boolean).join(' ')
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="flicker font-display text-[27px] font-semibold tracking-wide">
          <span className="mr-2 text-accent/70">♡</span>
          {title}
        </h1>
        {subtitle && <p className="mt-1 max-w-2xl text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

export function Panel({
  title,
  icon,
  actions,
  children,
  className,
  featured
}: {
  title?: ReactNode
  icon?: IconName
  actions?: ReactNode
  children: ReactNode
  className?: string
  featured?: boolean
}) {
  const I = icon ? Icon[icon] : null
  return (
    <section className={cx('panel p-5', featured && 'edge', className)}>
      {(title || actions) && (
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-dashed border-accent/20 pb-3">
          <h2 className="flex items-center gap-2.5 font-display text-[14px] font-semibold tracking-wide">
            {I && (
              <span className="grid h-7 w-7 place-items-center rounded-lg border border-accent/25 bg-accent/10 text-accent shadow-[0_0_10px_-2px_rgb(var(--accent)/0.6)]">
                <I size={15} />
              </span>
            )}
            {title}
            <span className="text-accent/60">♡</span>
          </h2>
          {actions}
        </div>
      )}
      {children}
    </section>
  )
}

/** Accessible tooltip: shown on hover and keyboard focus, linked via aria-describedby. */
export function Tip({ text, children, className }: { text: string; children: ReactNode; className?: string }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  return (
    <span
      className={cx('relative inline-flex', className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      aria-describedby={id}
    >
      {children}
      <span
        id={id}
        role="tooltip"
        // Closed tooltips use display:none so they never widen the layout;
        // aria-describedby still reads text from hidden elements.
        className={cx(
          'pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 w-max max-w-[260px] -translate-x-1/2 rounded-md border border-line/10 bg-raised px-2.5 py-1.5 text-[11.5px] leading-snug text-ink shadow-card',
          !open && 'hidden'
        )}
      >
        {text}
      </span>
    </span>
  )
}

const PROV_STYLE: Record<Provenance, string> = {
  verified: 'border-ok/30 bg-ok/10 text-ok',
  manual: 'border-info/30 bg-info/10 text-info',
  unavailable: 'border-dashed border-line/20 text-faint'
}

/** Every data value that could be mistaken for Discord data carries one of these. */
export function ProvenanceBadge({ source, compact }: { source: Provenance; compact?: boolean }) {
  const { t } = useApp()
  const icon = source === 'verified' ? <Icon.Shield size={12} /> : source === 'manual' ? <Icon.Edit size={12} /> : <Icon.Lock size={12} />
  return (
    <Tip text={t(`prov.${source}.hint`)}>
      <span tabIndex={0} className={cx('chip', PROV_STYLE[source])}>
        {icon}
        {!compact && t(`prov.${source}`)}
      </span>
    </Tip>
  )
}

export function SimBadge({ className }: { className?: string }) {
  return (
    <span className={cx('chip border-warn/40 bg-warn/10 font-mono tracking-widest text-warn', className)}>SIMULATION</span>
  )
}

export function EstimateBadge({ minutes }: { minutes: number | null }) {
  const { t } = useApp()
  if (minutes === null) return <span className="chip border-dashed border-line/20 text-faint">{t('est.unknown')}</span>
  return (
    <Tip text={t('est.hint')}>
      <span tabIndex={0} className="chip border-line/15 text-muted">
        <Icon.Hourglass size={12} />
        {t('est.value', { v: formatCountdown(minutes * 60_000) })}
      </span>
    </Tip>
  )
}

export const BUCKET_TONE: Record<UrgencyBucket, { text: string; bg: string; ring: string; dot: string }> = {
  expired: { text: 'text-faint', bg: 'bg-line/5', ring: 'border-line/15', dot: 'bg-faint' },
  soon: { text: 'text-danger', bg: 'bg-danger/10', ring: 'border-danger/35', dot: 'bg-danger' },
  today: { text: 'text-warn', bg: 'bg-warn/10', ring: 'border-warn/30', dot: 'bg-warn' },
  later: { text: 'text-accent', bg: 'bg-accent/10', ring: 'border-accent/30', dot: 'bg-accent' },
  none: { text: 'text-muted', bg: 'bg-line/5', ring: 'border-dashed border-line/20', dot: 'bg-muted' }
}

export function CountdownChip({ expiresAt, bucket, now }: { expiresAt: string | null; bucket: UrgencyBucket; now: Date }) {
  const { t, locale, timeZone } = useApp()
  const tone = BUCKET_TONE[bucket]
  if (!expiresAt) {
    return <span className={cx('chip', tone.ring, tone.text)}>{t('deadline.none')}</span>
  }
  const ms = Date.parse(expiresAt) - now.getTime()
  const abs = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(expiresAt))
  return (
    <Tip text={`${abs} (${timeZone})`}>
      <span tabIndex={0} className={cx('chip font-mono', tone.ring, tone.bg, tone.text)}>
        <Icon.Clock size={12} />
        {ms <= 0 ? t('deadline.expired') : formatCountdown(ms)}
      </span>
    </Tip>
  )
}

export function ProgressBar({
  value,
  tone = 'accent',
  label,
  striped
}: {
  value: number | null
  tone?: 'accent' | 'info' | 'ok' | 'warn'
  label: string
  striped?: boolean
}) {
  const color = { accent: 'bg-accent', info: 'bg-info', ok: 'bg-ok', warn: 'bg-warn' }[tone]
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value ?? undefined}
      aria-valuetext={value === null ? 'unavailable' : `${Math.round(value)}%`}
      className="h-1.5 w-full overflow-hidden rounded-full bg-line/[0.07]"
    >
      {value !== null && (
        <div
          className={cx('h-full rounded-full transition-[width] duration-500', color, striped && 'sim-stripes')}
          style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
        />
      )}
    </div>
  )
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative h-5 w-9 shrink-0 rounded-full border transition disabled:opacity-40',
        checked ? 'border-accent/60 bg-accent/80' : 'border-line/15 bg-line/10'
      )}
    >
      <span
        className={cx(
          'absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full bg-white shadow transition-all',
          checked ? 'left-[18px]' : 'left-[2px]'
        )}
      />
    </button>
  )
}

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="label mb-1.5 block">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11.5px] text-faint">{hint}</span>}
    </label>
  )
}

export function Select<T extends string>({
  value,
  onChange,
  options,
  label,
  className
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
  label: string
  className?: string
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} className={cx('input cursor-pointer pr-8', className)}>
      {options.map((o) => (
        <option key={o.value} value={o.value} className="bg-raised">
          {o.label}
        </option>
      ))}
    </select>
  )
}

export function Modal({
  title,
  onClose,
  children,
  footer,
  wide
}: {
  title: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const first = ref.current?.querySelector<HTMLElement>('input, textarea, select, button')
    first?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current()
      if (e.key === 'Tab' && ref.current) {
        const items = [...ref.current.querySelectorAll<HTMLElement>('input, textarea, select, button, [tabindex="0"]')].filter((x) => !x.hasAttribute('disabled'))
        if (!items.length) return
        const [a, z] = [items[0]!, items[items.length - 1]!]
        if (e.shiftKey && document.activeElement === a) {
          e.preventDefault()
          z.focus()
        } else if (!e.shiftKey && document.activeElement === z) {
          e.preventDefault()
          a.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      prev?.focus()
    }
    // once per opening: a new onClose identity must not steal focus again
  }, [])
  return createPortal(
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/60 p-6 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cx('panel edge flex max-h-full w-full animate-rise flex-col !bg-surface', wide ? 'max-w-4xl' : 'max-w-lg')}
      >
        <div className="flex items-center justify-between border-b border-line/[0.07] px-6 py-4">
          <h2 id={titleId} className="font-display text-[17px] font-semibold">
            {title}
          </h2>
          <button className="btn-quiet" onClick={onClose} aria-label="Close">
            <Icon.X />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line/[0.07] px-6 py-4">{footer}</div>}
      </div>
    </div>,
    document.body
  )
}

export function Confirm({
  title,
  body,
  confirmLabel,
  onConfirm,
  onClose,
  danger
}: {
  title: string
  body: string
  confirmLabel: string
  onConfirm: () => void
  onClose: () => void
  danger?: boolean
}) {
  const { t } = useApp()
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            className={danger ? 'btn-danger' : 'btn-primary'}
            onClick={() => {
              onConfirm()
              onClose()
            }}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="text-muted">{body}</p>
    </Modal>
  )
}

export function EmptyState({
  icon,
  title,
  body,
  action
}: {
  icon: IconName
  title: string
  body: string
  action?: ReactNode
}) {
  const I = Icon[icon]
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="relative mb-5 grid h-20 w-20 place-items-center">
        <div className="absolute inset-0 rounded-full border border-accent/20" />
        <div className="absolute inset-3 rounded-full border border-dashed border-accent/25" />
        <div className="absolute inset-0 rounded-full bg-accent/10 blur-xl" />
        <I size={30} className="relative text-accent" />
        <Icon.Heart filled size={13} className="absolute -right-1 -top-1 animate-heartbeat text-accent drop-shadow-[0_0_5px_rgb(var(--accent))]" />
        <Icon.Heart filled size={10} className="absolute -bottom-1 -left-1.5 animate-pulseDot text-accent/70" />
      </div>
      <p className="font-display text-[16px] font-semibold">{title}</p>
      <p className="mt-1.5 max-w-sm text-muted">{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function Stat({ label, value, tone, icon, hint }: { label: string; value: ReactNode; tone?: string; icon: IconName; hint?: string }) {
  const I = Icon[icon]
  return (
    <div className="panel relative overflow-hidden p-4">
      <div className="flex items-center justify-between">
        <span className="label">{label}</span>
        <I size={16} className={cx('opacity-80', tone ?? 'text-accent')} />
      </div>
      <div className={cx('mt-2 font-display text-[30px] font-semibold leading-none tabular-nums', tone)}>{value}</div>
      {hint && <div className="mt-1.5 truncate text-[12px] text-faint">{hint}</div>}
    </div>
  )
}

export function Toasts() {
  const { toasts, dismissToast } = useApp()
  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-50 flex w-[340px] flex-col gap-2" aria-live="polite">
      {toasts.map((x) => (
        <div
          key={x.id}
          role={x.kind === 'error' ? 'alert' : 'status'}
          className={cx(
            'pointer-events-auto flex animate-rise items-start gap-2.5 rounded-xl border bg-raised/95 px-3.5 py-3 shadow-card backdrop-blur',
            x.kind === 'error' ? 'border-danger/40' : x.kind === 'ok' ? 'border-ok/30' : 'border-line/10'
          )}
        >
          {x.kind === 'error' ? <Icon.HeartBroken className="mt-0.5 text-danger" size={16} /> : x.kind === 'ok' ? <Icon.Heart filled className="mt-0.5 animate-heartbeat text-accent" size={16} /> : <Icon.Info className="mt-0.5 text-info" size={16} />}
          <p className="flex-1 text-[12.5px] leading-snug">{x.text}</p>
          <button className="text-faint hover:text-ink" onClick={() => dismissToast(x.id)} aria-label="Dismiss">
            <Icon.X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-line/15 bg-line/5 px-1.5 py-px font-mono text-[10.5px] text-muted">{children}</kbd>
}
