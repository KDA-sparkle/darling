import { CheckCircle2, Info, MoreHorizontal, X, XCircle } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode
} from "react";

import { cx } from "../../lib/format";
import { useApp, useT } from "../../lib/store";
import { Button } from "./primitives";

/* ------------------------------ Dialog ------------------------------ */

/** Native <dialog> gives a focus trap, Escape to close and inert background for free. */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  wide
}: {
  open: boolean;
  onClose(): void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const t = useT();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
      onClick={e => e.target === ref.current && onClose()}
      className={cx(
        "m-auto rounded-2xl border border-white/15 bg-surface p-0 text-fg shadow-2xl shadow-black/60 backdrop:bg-black/65 backdrop:backdrop-blur-[2px] open:animate-rise",
        wide ? "w-[640px]" : "w-[460px]",
        "max-w-[calc(100vw-48px)]"
      )}
    >
      {open && (
        <>
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
            <h2 id={titleId} className="font-display text-base font-semibold">
              {title}
            </h2>
            <button
              type="button"
              aria-label={t("Close")}
              onClick={onClose}
              className="rounded-md p-1 text-faint hover:text-fg"
            >
              <X className="size-4" />
            </button>
          </div>
          <div className="max-h-[70vh] overflow-y-auto px-5 py-4 text-[13px] leading-relaxed text-muted">
            {children}
          </div>
          {footer && <div className="flex justify-end gap-2 border-t border-white/10 px-5 py-3">{footer}</div>}
        </>
      )}
    </dialog>
  );
}

export function ConfirmHost() {
  const { confirmRequest, resolveConfirm } = useApp();
  const t = useT();
  return (
    <Dialog
      open={!!confirmRequest}
      onClose={() => resolveConfirm(false)}
      title={confirmRequest?.title ?? ""}
      footer={
        <>
          <Button variant="ghost" onClick={() => resolveConfirm(false)}>
            {t("Cancel")}
          </Button>
          <Button
            variant={confirmRequest?.danger ? "danger" : "primary"}
            onClick={() => resolveConfirm(true)}
            autoFocus
          >
            {confirmRequest?.confirmLabel ?? t("Confirm")}
          </Button>
        </>
      }
    >
      {confirmRequest?.body}
    </Dialog>
  );
}

/* ------------------------------ Toasts ------------------------------ */

export function Toaster() {
  const { toasts, dismissToast } = useApp();
  const t = useT();
  const icons = { success: CheckCircle2, error: XCircle, info: Info };
  const tones = { success: "text-ok", error: "text-bad", info: "text-info" };
  return (
    <div aria-live="polite" className="pointer-events-none fixed right-5 bottom-5 z-50 flex w-[360px] flex-col gap-2">
      {toasts.map(item => {
        const Icon = icons[item.tone];
        return (
          <div
            key={item.id}
            role={item.tone === "error" ? "alert" : "status"}
            className="pointer-events-auto flex animate-rise gap-3 rounded-xl border border-white/15 bg-white/[0.08] px-4 py-3 shadow-xl shadow-black/50 backdrop-blur"
          >
            <Icon className={cx("mt-0.5 size-4 shrink-0", tones[item.tone])} />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-fg">{item.title}</div>
              {item.body && (
                <div className="mt-0.5 text-[13px] leading-relaxed break-words text-muted">{item.body}</div>
              )}
            </div>
            <button
              type="button"
              aria-label={t("Dismiss")}
              onClick={() => dismissToast(item.id)}
              className="self-start text-faint hover:text-fg"
            >
              <X className="size-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------ Tooltip ------------------------------ */

export function Tooltip({
  content,
  children,
  side = "top"
}: {
  content: ReactNode;
  children: ReactElement;
  side?: "top" | "bottom" | "right";
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const pos = {
    top: "bottom-full left-1/2 mb-2 -translate-x-1/2",
    bottom: "top-full left-1/2 mt-2 -translate-x-1/2",
    right: "left-full top-1/2 ml-2 -translate-y-1/2"
  }[side];
  return (
    <span
      className="relative inline-flex"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      aria-describedby={open ? id : undefined}
    >
      {children}
      {open && (
        <span
          id={id}
          role="tooltip"
          className={cx(
            "pointer-events-none absolute z-40 w-max max-w-64 animate-fade-in rounded-md border border-white/15 bg-white/[0.055] px-2.5 py-1.5 text-[12px] leading-snug font-normal text-fg normal-case shadow-lg",
            pos
          )}
        >
          {content}
        </span>
      )}
    </span>
  );
}

/* ------------------------------ Dropdown menu ------------------------------ */

export interface MenuItem {
  label: string;
  icon?: ComponentType<{ className?: string }>;
  onSelect(): void;
  danger?: boolean;
  disabled?: boolean;
  hint?: string;
}

export function Menu({ items, label: labelProp, trigger }: { items: MenuItem[]; label?: string; trigger?: ReactNode }) {
  const t = useT();
  const label = labelProp ?? t("More actions");
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    (listRef.current?.querySelector("button:not(:disabled)") as HTMLElement | null)?.focus();
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const onKey = (e: KeyboardEvent) => {
    const buttons = [...(listRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") {
      setOpen(false);
      (root.current?.querySelector("button") as HTMLElement | null)?.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      buttons[(i + 1) % buttons.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      buttons[(i - 1 + buttons.length) % buttons.length]?.focus();
    }
  };

  return (
    <div ref={root} className="relative inline-flex" onKeyDown={onKey}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        aria-label={label}
        title={label}
        onClick={() => setOpen(o => !o)}
        className="inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg px-2 text-muted transition-colors hover:bg-accent-soft hover:text-fg"
      >
        {trigger ?? <MoreHorizontal className="size-4" />}
      </button>
      {open && (
        <div
          ref={listRef}
          id={id}
          role="menu"
          className="absolute top-full right-0 z-40 mt-1 min-w-52 animate-fade-in rounded-xl border border-white/15 bg-white/[0.055] p-1 shadow-xl shadow-black/50"
        >
          {items.map(item => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              title={item.hint}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              className={cx(
                "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors focus:outline-none disabled:opacity-40",
                item.danger
                  ? "text-bad hover:bg-bad/10 focus:bg-bad/10"
                  : "text-fg hover:bg-accent-soft focus:bg-accent-soft"
              )}
            >
              {item.icon && <item.icon className="size-4 shrink-0 opacity-80" />}
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
