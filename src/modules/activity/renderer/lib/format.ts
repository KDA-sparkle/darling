import { en, type T } from "@activity-shared/i18n";

export function formatDateTime(ts: number | null | undefined, locale = "en-GB") {
  if (!ts) return "-";
  return new Date(ts).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
}

export function formatTime(ts: number | null | undefined, locale = "en-GB") {
  if (!ts) return "-";
  return new Date(ts).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function formatRelative(ts: number | null | undefined, now = Date.now(), t: T = en, locale = "en-GB") {
  if (!ts) return t("never");
  const s = Math.round((now - ts) / 1000);
  if (s < 5) return t("just now");
  if (s < 60) return t("{n}s ago", { n: s });
  const m = Math.round(s / 60);
  if (m < 60) return t("{n} min ago", { n: m });
  const h = Math.round(m / 60);
  if (h < 48) return t("{n} h ago", { n: h });
  return formatDateTime(ts, locale);
}

/** mm:ss or h:mm:ss */
export function formatClock(totalSec: number) {
  const sec = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}
