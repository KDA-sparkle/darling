import { AlertTriangle, CircleSlash, Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes, ComponentType, HTMLAttributes, ReactNode } from "react";

import { cx } from "../../lib/format";
import { useT } from "../../lib/store";
import { N_ } from "@activity-shared/i18n";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "outline";
type Size = "sm" | "md";

const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-accent-strong text-white hover:bg-accent shadow-[0_0_0_1px_rgb(255_255_255/0.06)_inset,0_6px_20px_-8px_rgb(var(--accent)/0.55)]",
  secondary: "bg-white/[0.055] text-fg hover:bg-white/[0.09] border border-white/10",
  outline: "border border-white/15 text-fg hover:bg-accent-soft",
  ghost: "text-muted hover:text-fg hover:bg-accent-soft",
  danger: "bg-bad/12 text-bad border border-bad/30 hover:bg-bad/20"
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: ComponentType<{ className?: string }>;
  loading?: boolean;
}

export function Button({
  variant = "secondary",
  size = "md",
  icon: Icon,
  loading,
  className,
  children,
  disabled,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45",
        size === "sm" ? "h-8 px-3 text-[13px]" : "h-9 px-4 text-sm",
        VARIANTS[variant],
        className
      )}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : Icon ? <Icon className="size-4 shrink-0" /> : null}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  icon: Icon,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; icon: ComponentType<{ className?: string }> }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={cx(
        "inline-flex size-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-accent-soft hover:text-fg disabled:opacity-40",
        className
      )}
    >
      <Icon className="size-4" />
    </button>
  );
}

export type BadgeTone = "neutral" | "accent" | "ok" | "warn" | "bad" | "info";
const BADGE: Record<BadgeTone, string> = {
  neutral: "bg-white/[0.06] text-muted",
  accent: "bg-accent-soft text-accent-fg",
  ok: "bg-ok/12 text-ok",
  warn: "bg-warn/12 text-warn",
  bad: "bg-bad/12 text-bad",
  info: "bg-info/12 text-info"
};

/** A quiet, natural-case tag — soft tinted fill, no border, no shouting caps. */
export function Badge({
  tone = "neutral",
  children,
  icon: Icon,
  title,
  className
}: {
  tone?: BadgeTone;
  children: ReactNode;
  icon?: ComponentType<{ className?: string }>;
  title?: string;
  className?: string;
}) {
  return (
    <span
      title={title}
      className={cx(
        "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] font-medium whitespace-nowrap",
        BADGE[tone],
        className
      )}
    >
      {Icon && <Icon className="size-3" />}
      {children}
    </span>
  );
}

/**
 * Data-provenance indicators. Rendered as a discreet colored dot + natural-case
 * label (matching the title-bar status dots) so they read as quiet metadata in a
 * card header rather than loud debug stickers.
 */
export type ModeBadgeKind = "simulation" | "connected" | "live" | "unsupported" | "error" | "local";
const MODE: Record<ModeBadgeKind, [string, string, string, string]> = {
  simulation: [
    "bg-accent shadow-[0_0_8px] shadow-accent",
    "text-accent-fg",
    N_("Simulation"),
    N_("Shown only inside this app. Nobody on Discord can see it.")
  ],
  connected: ["bg-ok shadow-[0_0_8px] shadow-ok", "text-ok", N_("Connected"), N_("Handshake with Discord succeeded (READY received).")],
  live: ["bg-info shadow-[0_0_8px] shadow-info", "text-info", N_("Live data"), N_("Received from Discord in this session.")],
  unsupported: ["bg-faint", "text-faint", N_("Not available"), N_("No documented, supported API exists for this.")],
  error: ["bg-bad shadow-[0_0_8px] shadow-bad", "text-bad", N_("Error"), N_("The last attempt failed. See the message for details.")],
  local: ["bg-faint", "text-muted", N_("Local only"), N_("Stored on this computer. Never sent to Discord.")]
};
export function ModeBadge({ kind, className }: { kind: ModeBadgeKind; className?: string }) {
  const t = useT();
  const [dot, text, label, title] = MODE[kind];
  return (
    <span
      title={t(title)}
      className={cx("inline-flex items-center gap-1.5 text-[12px] font-medium whitespace-nowrap", text, className)}
    >
      <span className={cx("size-1.5 shrink-0 rounded-full", dot)} />
      {t(label)}
    </span>
  );
}

export function Card({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...rest}
      className={cx(
        "dam-card rounded-2xl border border-accent/20 bg-surface/90 backdrop-blur-md shadow-[0_0_0_1px_rgb(255_255_255/0.05),0_1px_0_rgb(255_255_255/0.05)_inset,0_18px_44px_-24px_rgb(0_0_0/0.9)]",
        className
      )}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  description,
  actions,
  icon: Icon
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  icon?: ComponentType<{ className?: string }>;
}) {
  return (
    <div className="flex items-start gap-3.5 rounded-t-2xl bg-white/[0.015] px-6 pt-5 pb-4">
      {Icon && (
        <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-fg">
          <Icon className="size-[18px]" />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <h3 className="font-display text-[15.5px] font-semibold tracking-tight text-fg">{title}</h3>
        {description && <p className="mt-1 text-[13px] leading-relaxed text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2.5">{actions}</div>}
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  const t = useT();
  return (
    <div role="status" className="flex items-center gap-2 text-sm text-muted">
      <Loader2 className="size-4 animate-spin text-accent" />
      {label ?? t("Loading")}
    </div>
  );
}

export function EmptyState({
  icon: Icon = CircleSlash,
  title,
  children,
  action
}: {
  icon?: ComponentType<{ className?: string }>;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-accent-soft text-accent-fg/80 ring-1 ring-accent/15">
        <Icon className="size-6" />
      </div>
      <div className="dam-empty-title text-[15px] font-semibold tracking-tight text-fg">{title}</div>
      {children && <div className="mt-1.5 max-w-md text-[13px] leading-relaxed text-muted">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Callout({
  tone = "info",
  title,
  children,
  icon: Icon = AlertTriangle
}: {
  tone?: "info" | "warn" | "bad" | "accent";
  title?: string;
  children: ReactNode;
  icon?: ComponentType<{ className?: string }>;
}) {
  const styles = {
    info: "border-info/20 bg-info/5 text-info",
    warn: "border-warn/25 bg-warn/5 text-warn",
    bad: "border-bad/25 bg-bad/5 text-bad",
    accent: "border-accent/25 bg-accent-soft text-accent-fg"
  }[tone];
  return (
    <div className={cx("flex gap-3 rounded-xl border px-5 py-4 text-[13px] leading-relaxed", styles)}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="text-fg/85">
        {title && <div className="mb-0.5 font-semibold text-fg">{title}</div>}
        {children}
      </div>
    </div>
  );
}

export function KV({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2 text-[13px]">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className={cx("min-w-0 truncate text-right text-fg", mono && "font-mono text-[12px]")} data-selectable>
        {children}
      </dd>
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  badges
}: {
  title: string;
  description: ReactNode;
  actions?: ReactNode;
  badges?: ReactNode;
}) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <div className="flex items-center gap-2.5">
          <h1 className="font-display text-[26px] font-semibold tracking-tight text-fg">{title}</h1>
          {badges}
        </div>
        <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-muted">{description}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
