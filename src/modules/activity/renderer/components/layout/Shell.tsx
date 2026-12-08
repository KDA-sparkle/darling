import {
  Gauge,
  LayoutGrid,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UserRound
} from "lucide-react";
import { useEffect, type ComponentType, type ReactNode } from "react";

import { cx } from "../../lib/format";
import { profileName } from "../../lib/labels";
import { useSnapshot, useT, useYandere } from "../../lib/store";
import { Tooltip } from "../ui/overlay";
import { WindowControls } from "./WindowControls";
import { DiaryNote, Heartbeat, HeartTrail } from "./Yandere";
import { N_ } from "@activity-shared/i18n";

export type PageId = "dashboard" | "activities" | "control" | "studio" | "profiles" | "diagnostics" | "settings";

export const NAV: { id: PageId; label: string; icon: ComponentType<{ className?: string }> }[] = [
  { id: "dashboard", label: N_("Dashboard"), icon: Gauge },
  { id: "activities", label: N_("Activities"), icon: LayoutGrid },
  { id: "control", label: N_("Activity Control"), icon: ShieldCheck },
  { id: "studio", label: N_("Activity Studio"), icon: Sparkles },
  { id: "profiles", label: N_("Profiles"), icon: UserRound },
  { id: "diagnostics", label: N_("Diagnostics"), icon: Stethoscope },
  { id: "settings", label: N_("Settings"), icon: Settings }
];

export function Logo({ className }: { className?: string }) {
  const yandere = useYandere();
  return (
    <img
      src="/app-icon.png"
      alt=""
      className={cx(
        "rounded-lg object-cover ring-1 ring-accent/40 shadow-[0_0_18px_-4px_var(--accent)]",
        yandere && "shadow-[0_0_14px_-2px_rgb(225_29_72/0.7)]",
        className
      )}
    />
  );
}

function StatusDot({ tone }: { tone: "ok" | "warn" | "bad" | "idle" | "accent" }) {
  const c = { ok: "bg-ok", warn: "bg-warn", bad: "bg-bad", idle: "bg-faint", accent: "bg-accent" }[tone];
  return <span className={cx("size-1.5 rounded-full", c, tone === "ok" && "shadow-[0_0_8px] shadow-ok")} />;
}

function TitleBar({ collapsed, onToggle }: { collapsed: boolean; onToggle(): void }) {
  const s = useSnapshot();
  const t = useT();
  const yandere = useYandere();
  const d = s.discord;
  const profile = s.profiles.profiles.find(p => p.id === s.profiles.activeProfileId);
  const app =
    d.process.running === "yes"
      ? (["ok", N_("Discord running")] as const)
      : d.process.running === "no"
        ? (["bad", N_("Discord not running")] as const)
        : (["idle", N_("Discord: unknown")] as const);
  const conn =
    d.connection.state === "ready"
      ? (["ok", N_("Connected")] as const)
      : d.connection.state === "error"
        ? (["bad", N_("Connection error")] as const)
        : d.connection.state === "connecting"
          ? (["warn", N_("Connecting…")] as const)
          : ([
              "idle",
              d.connection.state === "disabled" ? N_("Integration not configured") : N_("Not connected")
            ] as const);

  return (
    <header className="drag relative z-[1] flex h-11 shrink-0 items-center gap-3 border-b border-white/10 bg-surface/60 pl-3 backdrop-blur">
      <button
        type="button"
        onClick={onToggle}
        aria-label={t(collapsed ? "Expand sidebar" : "Collapse sidebar")}
        title={t(collapsed ? "Expand sidebar" : "Collapse sidebar")}
        className="no-drag rounded-md p-1.5 text-faint hover:bg-accent-soft hover:text-fg"
      >
        {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
      </button>
      <Logo className="size-6" />
      <div className="font-display text-[13px] font-semibold tracking-wide text-fg">
        Discord Activity Manager <span className="ml-1 font-normal text-faint">v{s.info.version}</span>
      </div>
      {yandere && <Heartbeat />}
      <div className="ml-auto flex items-center gap-4 text-[12px] text-muted">
        <span className="flex items-center gap-1.5" title={t("Windows process check for Discord.exe")}>
          <StatusDot tone={app[0]} />
          {t(app[1])}
        </span>
        <span className="flex items-center gap-1.5" title={t("Local RPC connection with your application ID")}>
          <StatusDot tone={conn[0]} />
          {t(conn[1])}
        </span>
        {s.simulation.presetId && (
          <span
            className="flex items-center gap-1.5 text-accent-fg"
            title={t("A preset is simulated locally. Not visible on Discord.")}
          >
            <StatusDot tone="accent" />
            {t("Simulating")}
          </span>
        )}
        {profile && (
          <span className="rounded-md border border-white/10 px-2 py-0.5 text-muted">
            {t("Profile: {name}", { name: profileName(profile, t) })}
          </span>
        )}
      </div>
      <WindowControls />
    </header>
  );
}

function Sidebar({ page, onNavigate, collapsed }: { page: PageId; onNavigate(p: PageId): void; collapsed: boolean }) {
  const s = useSnapshot();
  const yandere = useYandere();
  const t = useT();
  return (
    <nav
      aria-label={t("Main")}
      className={cx(
        "flex shrink-0 flex-col border-r border-white/10 bg-surface/40 py-3 transition-[width] duration-200",
        collapsed ? "w-[60px]" : "w-[224px]"
      )}
    >
      {yandere && !collapsed && <DiaryNote />}
      <ul className="flex flex-col gap-0.5 px-2">
        {NAV.map((item, i) => {
          const active = page === item.id;
          const btn = (
            <button
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => onNavigate(item.id)}
              className={cx(
                "group relative flex h-9 w-full items-center gap-3 rounded-lg px-2.5 text-[13px] font-medium transition-colors",
                active ? "bg-accent-soft text-fg" : "text-muted hover:bg-white/[0.03] hover:text-fg"
              )}
            >
              {active && (
                <span className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-accent shadow-[0_0_10px_var(--accent)]" />
              )}
              <item.icon
                className={cx("size-[18px] shrink-0", active ? "text-accent-fg" : "text-faint group-hover:text-muted")}
              />
              {!collapsed && (
                <span className="truncate">
                  {t(item.label)}
                  {active && yandere && <span className="text-accent"> ♥</span>}
                </span>
              )}
              {!collapsed && (
                <span className="ml-auto text-[10px] text-faint opacity-0 transition-opacity group-hover:opacity-100">
                  Ctrl+{i + 1}
                </span>
              )}
            </button>
          );
          return (
            <li key={item.id}>
              {collapsed ? (
                <Tooltip content={`${t(item.label)} (Ctrl+${i + 1})`} side="right">
                  {btn}
                </Tooltip>
              ) : (
                btn
              )}
            </li>
          );
        })}
      </ul>
      {!collapsed && (
        <div className="mt-auto px-4 text-[11px] leading-relaxed text-faint">
          {t("{presets} presets · {entries} catalogue entries", {
            presets: s.presets.presets.length,
            entries: s.catalog.entries.length
          })}
          <br />
          {t("All data stays on this computer.")}
          {yandere && s.settings.launchCount > 0 && (
            <span className="dam-hand mt-3 block -rotate-2 text-[17px]">
              {t("visit no. {n}", { n: s.settings.launchCount })} ♡
            </span>
          )}
        </div>
      )}
    </nav>
  );
}

export function Shell({
  page,
  onNavigate,
  collapsed,
  onToggleCollapsed,
  children
}: {
  page: PageId;
  onNavigate(p: PageId): void;
  collapsed: boolean;
  onToggleCollapsed(): void;
  children: ReactNode;
}) {
  const yandere = useYandere();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey) return;
      const n = Number(e.key);
      if (n >= 1 && n <= NAV.length) {
        e.preventDefault();
        onNavigate(NAV[n - 1]!.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNavigate]);

  return (
    <div className="app-backdrop flex h-full flex-col">
      {yandere && <HeartTrail />}
      <TitleBar collapsed={collapsed} onToggle={onToggleCollapsed} />
      <div className="relative z-[1] flex min-h-0 flex-1">
        <Sidebar page={page} onNavigate={onNavigate} collapsed={collapsed} />
        <main className="min-w-0 flex-1 overflow-y-auto">
          <div key={page} className="mx-auto max-w-[1440px] animate-rise px-10 py-9">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
