import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import type { AppSnapshot, IpcChannel, IpcInput, IpcOutputs } from "@activity-shared/ipc";
import { LOCALES, makeT, type Lang, type T } from "@activity-shared/i18n";

export type ToastTone = "success" | "error" | "info";
export interface Toast {
  id: number;
  tone: ToastTone;
  title: string;
  body?: string;
}

export interface ConfirmOptions {
  title: string;
  body: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
}

interface AppContextValue {
  snapshot: AppSnapshot | null;
  loadError: string | null;
  toasts: Toast[];
  toast(tone: ToastTone, title: string, body?: string): void;
  dismissToast(id: number): void;
  confirm(opts: ConfirmOptions): Promise<boolean>;
  confirmRequest: ConfirmOptions | null;
  resolveConfirm(v: boolean): void;
  reload(): void;
}

const AppContext = createContext<AppContextValue | null>(null);

/** Typed call into the main process. Errors carry a user-facing message from main. */
export function call<C extends IpcChannel>(
  channel: C,
  ...input: IpcInput<C> extends undefined ? [] : [IpcInput<C>]
): Promise<IpcOutputs[C]> {
  return window.dam.invoke(channel, ...input);
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirmRequest, setConfirmRequest] = useState<(ConfirmOptions & { resolve(v: boolean): void }) | null>(null);
  const nextId = useRef(1);

  const fetchSnapshot = useCallback(
    () =>
      call("state:get")
        .then(setSnapshot)
        .catch((e: Error) => setLoadError(e.message)),
    []
  );
  const load = useCallback(() => {
    setLoadError(null);
    void fetchSnapshot();
  }, [fetchSnapshot]);

  useEffect(() => {
    void fetchSnapshot();
    return window.dam.onStateChanged(setSnapshot);
  }, [fetchSnapshot]);

  // Appearance (theme / accent / lang on <html>) is owned by the Discord Suite
  // shell, so this module no longer writes to the document element.

  const dismissToast = useCallback((id: number) => setToasts(t => t.filter(x => x.id !== id)), []);
  const toast = useCallback(
    (tone: ToastTone, title: string, body?: string) => {
      const id = nextId.current++;
      setToasts(t => [...t.slice(-3), { id, tone, title, body }]);
      setTimeout(() => dismissToast(id), tone === "error" ? 7000 : 4000);
    },
    [dismissToast]
  );

  const confirm = useCallback(
    (opts: ConfirmOptions) => new Promise<boolean>(resolve => setConfirmRequest({ ...opts, resolve })),
    []
  );

  const resolveConfirm = useCallback(
    (v: boolean) => {
      confirmRequest?.resolve(v);
      setConfirmRequest(null);
    },
    [confirmRequest]
  );

  const value = useMemo<AppContextValue>(
    () => ({
      snapshot,
      loadError,
      toasts,
      toast,
      dismissToast,
      confirm,
      confirmRequest,
      resolveConfirm,
      reload: load
    }),
    [snapshot, loadError, toasts, toast, dismissToast, confirm, confirmRequest, resolveConfirm, load]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp outside AppProvider");
  return ctx;
}

/** Snapshot is guaranteed once the shell renders pages. */
export function useSnapshot(): AppSnapshot {
  const { snapshot } = useApp();
  if (!snapshot) throw new Error("Snapshot not loaded");
  return snapshot;
}

/**
 * Wraps an IPC action with a busy flag and error toast. Success toasts are opt-in so the UI never
 * claims success the main process didn't report.
 */
export function useAction() {
  const { toast } = useApp();
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(
    async <T,>(
      key: string,
      fn: () => Promise<T>,
      success?: string | ((r: T) => string | null)
    ): Promise<T | undefined> => {
      setBusy(key);
      try {
        const r = await fn();
        const msg = typeof success === "function" ? success(r) : success;
        if (msg) toast("success", msg);
        return r;
      } catch (e) {
        toast("error", t("Action failed"), (e as Error).message);
        return undefined;
      } finally {
        setBusy(null);
      }
    },
    [toast, t]
  );
  return { busy, run };
}

export function useNow(intervalMs: number, enabled = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs, enabled]);
  return now;
}

function useLang(): Lang {
  const { snapshot } = useApp();
  return snapshot?.settings.language ?? "en";
}

/** Translator for the current UI language. The English text is the key. */
export function useT(): T {
  const lang = useLang();
  return useMemo(() => makeT(lang), [lang]);
}

/** BCP 47 locale for dates and numbers in the current UI language. */
export function useLocale(): string {
  return LOCALES[useLang()];
}

/** True while the yandere theme is active (extra decorations are rendered only then). */
export function useYandere(): boolean {
  const { snapshot } = useApp();
  return snapshot?.settings.theme === "yandere";
}
