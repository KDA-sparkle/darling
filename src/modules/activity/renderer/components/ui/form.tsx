import { ChevronDown, Heart, Search, X } from "lucide-react";
import {
  useId,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes
} from "react";

import { cx } from "../../lib/format";
import { useT, useYandere } from "../../lib/store";

const control =
  "w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 text-sm text-fg placeholder:text-faint transition-colors focus:border-accent/60 focus:outline-none focus:ring-2 focus:ring-accent/25 disabled:opacity-50 aria-[invalid=true]:border-bad/60";

export function Input({ className, invalid, ...rest }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return <input {...rest} aria-invalid={invalid || undefined} className={cx(control, "h-9", className)} />;
}

export function Textarea({
  className,
  invalid,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }) {
  return (
    <textarea
      {...rest}
      aria-invalid={invalid || undefined}
      className={cx(control, "min-h-20 py-2 leading-relaxed", className)}
    />
  );
}

export function Select({
  className,
  children,
  invalid,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }) {
  return (
    <div className="relative">
      <select
        {...rest}
        aria-invalid={invalid || undefined}
        className={cx(control, "h-9 cursor-pointer appearance-none pr-8", className)}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-faint" />
    </div>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
  badge
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  htmlFor?: string;
  badge?: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <label htmlFor={htmlFor} className="text-[12px] font-semibold tracking-wide text-muted uppercase">
          {label}
        </label>
        {badge}
      </div>
      {children}
      {error ? (
        <p className="text-[12px] text-bad">{error}</p>
      ) : hint ? (
        <p className="text-[12px] leading-relaxed text-faint">{hint}</p>
      ) : null}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled,
  badge
}: {
  checked: boolean;
  onChange(v: boolean): void;
  label: string;
  description?: ReactNode;
  disabled?: boolean;
  badge?: ReactNode;
}) {
  const id = useId();
  const t = useT();
  const yandere = useYandere();
  return (
    <div className={cx("flex items-start justify-between gap-4 py-3", disabled && "opacity-55")}>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <label htmlFor={id} className="text-sm font-medium text-fg">
            {label}
          </label>
          {badge}
        </div>
        {description && (
          <p id={`${id}-d`} className="mt-0.5 text-[13px] leading-relaxed text-muted">
            {description}
          </p>
        )}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={description ? `${id}-d` : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          "relative mt-0.5 h-5.5 w-10 shrink-0 rounded-full border transition-colors duration-200 disabled:cursor-not-allowed",
          checked ? "border-accent bg-accent-strong" : "border-white/15 bg-white/5"
        )}
      >
        <span
          className={cx(
            "absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform duration-200",
            checked ? "translate-x-[18px]" : "bg-white/70",
            yandere && "flex items-center justify-center"
          )}
        >
          {yandere && checked && <Heart className="size-2.5 fill-accent-strong text-accent-strong" />}
        </span>
        <span className="sr-only">{checked ? t("On") : t("Off")}</span>
      </button>
    </div>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder: placeholderProp,
  className
}: {
  value: string;
  onChange(v: string): void;
  placeholder?: string;
  className?: string;
}) {
  const t = useT();
  const placeholder = placeholderProp ?? t("Search");
  return (
    <div className={cx("relative", className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
      <input
        type="search"
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => e.key === "Escape" && onChange("")}
        placeholder={placeholder}
        aria-label={placeholder}
        className={cx(control, "h-9 pr-8 pl-9 [&::-webkit-search-cancel-button]:hidden")}
      />
      {value && (
        <button
          type="button"
          aria-label={t("Clear search")}
          onClick={() => onChange("")}
          className="absolute top-1/2 right-2 flex size-5 -translate-y-1/2 items-center justify-center rounded text-faint hover:text-fg"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

/** Accessible tablist with arrow-key navigation. */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label
}: {
  tabs: { id: T; label: string; badge?: ReactNode }[];
  value: T;
  onChange(v: T): void;
  label: string;
}) {
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = tabs.findIndex(t => t.id === value);
    let n = -1;
    if (e.key === "ArrowRight") n = (i + 1) % tabs.length;
    if (e.key === "ArrowLeft") n = (i - 1 + tabs.length) % tabs.length;
    if (n < 0) return;
    e.preventDefault();
    onChange(tabs[n]!.id);
    (e.currentTarget.children[n] as HTMLElement | undefined)?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKey}
      className="inline-flex max-w-full overflow-x-auto rounded-lg border border-white/10 bg-white/[0.04] p-0.5"
    >
      {tabs.map(t => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          tabIndex={value === t.id ? 0 : -1}
          onClick={() => onChange(t.id)}
          className={cx(
            "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-colors",
            value === t.id ? "bg-white/[0.055] text-fg shadow-sm" : "text-muted hover:text-fg"
          )}
        >
          {t.label}
          {t.badge}
        </button>
      ))}
    </div>
  );
}
