import {
  Activity,
  Cable,
  History,
  MonitorCheck,
  Radio,
  RefreshCw,
  Repeat,
  Sparkles,
  Star,
  Stethoscope,
  Unplug
} from "lucide-react";
import { useState, type ComponentType, type ReactNode } from "react";

import type { PageId } from "../components/layout/Shell";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  KV,
  ModeBadge,
  PageHeader,
  type BadgeTone
} from "../components/ui/primitives";
import { formatRelative, formatTime } from "../lib/format";
import { profileName } from "../lib/labels";
import { call, useAction, useLocale, useNow, useSnapshot, useT } from "../lib/store";
import { N_ } from "@activity-shared/i18n";

function Tile({
  icon: Icon,
  label,
  value,
  tone,
  source,
  children
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  value: string;
  tone: BadgeTone;
  source: string;
  children?: ReactNode;
}) {
  const ring = {
    ok: "text-ok",
    warn: "text-warn",
    bad: "text-bad",
    info: "text-info",
    accent: "text-accent-fg",
    neutral: "text-faint"
  }[tone];
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-[12px] font-medium text-muted">
        <Icon className={`size-4 ${ring}`} />
        {label}
      </div>
      <div className="mt-2 font-display text-lg font-semibold text-fg">{value}</div>
      <div className="mt-1 text-[11px] text-faint">{source}</div>
      {children}
    </Card>
  );
}

export const HISTORY_LABELS = {
  published: N_("Published to Discord"),
  "publish-failed": N_("Publish failed"),
  cleared: N_("Cleared on Discord"),
  "simulation-started": N_("Simulation started"),
  "simulation-stopped": N_("Simulation stopped")
} as const;
const HISTORY_TONES: Record<keyof typeof HISTORY_LABELS, BadgeTone> = {
  published: "ok",
  "publish-failed": "bad",
  cleared: "neutral",
  "simulation-started": "accent",
  "simulation-stopped": "neutral"
};

export const LEVEL_LABELS = { info: N_("info"), warning: N_("warning"), error: N_("error") } as const;

function RotationCard() {
  const s = useSnapshot();
  const t = useT();
  const now = useNow(1000);
  const { run } = useAction();
  const r = s.rotation;
  const presets = s.presets.presets;
  const [sel, setSel] = useState<string[]>(() => r.presetIds);
  const [mins, setMins] = useState(() => Math.max(1, Math.round(r.intervalSeconds / 60)) || 5);

  const toggle = (id: string) =>
    setSel(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  const start = () =>
    void run("rotation", () =>
      call("rotation:start", { presetIds: sel, intervalSeconds: Math.max(15, Math.round(mins * 60)) })
    );
  const stop = () => void run("rotation", () => call("rotation:stop"));

  const currentId = r.active ? r.presetIds[r.currentIndex] : null;
  const currentName = presets.find(p => p.id === currentId)?.name ?? "-";
  const secsLeft = r.active && r.nextAt ? Math.max(0, Math.round((r.nextAt - now) / 1000)) : null;

  return (
    <Card className={r.active ? "border-accent/30" : undefined}>
      <CardHeader
        icon={Repeat}
        title={t("Automatic rotation")}
        description={t("Cycle your published Rich Presence across several presets on a timer.")}
        actions={r.active ? <Badge tone="ok">{t("Rotating")}</Badge> : undefined}
      />
      <div className="space-y-4 px-6 py-5">
        {presets.length === 0 ? (
          <p className="text-[13px] text-faint">
            {t("Create presets in Activity Studio first, then pick them here to rotate.")}
          </p>
        ) : (
          <>
            {r.active && (
              <div className="rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-[13px]">
                {t("Now showing")}: <span className="font-medium">{currentName}</span>
                {secsLeft != null && <span className="text-faint"> · {t("next in {n}s", { n: secsLeft })}</span>}
              </div>
            )}
            <div className="max-h-56 space-y-1 overflow-y-auto">
              {presets.map(p => (
                <label
                  key={p.id}
                  className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-[13px] hover:bg-white/[0.04]"
                >
                  <input
                    type="checkbox"
                    checked={sel.includes(p.id)}
                    onChange={() => toggle(p.id)}
                    disabled={r.active}
                  />
                  <span className="truncate">{p.name}</span>
                </label>
              ))}
            </div>
            <div className="flex items-end gap-3">
              <label className="text-[13px]">
                <span className="mb-1 block text-faint">{t("Interval (minutes)")}</span>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={mins}
                  disabled={r.active}
                  onChange={e => setMins(Math.max(1, Number(e.target.value) || 1))}
                  className="w-28 rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-ink outline-none focus:border-accent/50 disabled:opacity-50"
                />
              </label>
              <div className="ml-auto">
                {r.active ? (
                  <Button variant="ghost" onClick={stop}>
                    {t("Stop rotation")}
                  </Button>
                ) : (
                  <Button variant="primary" onClick={start} disabled={sel.length < 2}>
                    {t("Start rotation")}
                  </Button>
                )}
              </div>
            </div>
            {!r.active && sel.length < 2 && (
              <p className="text-[12px] text-faint">{t("Pick at least two presets to rotate between.")}</p>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

export function DashboardPage({ navigate }: { navigate(p: PageId): void }) {
  const s = useSnapshot();
  const t = useT();
  const locale = useLocale();
  const now = useNow(15000);
  const { busy, run } = useAction();
  const d = s.discord;
  const profile = s.profiles.profiles.find(p => p.id === s.profiles.activeProfileId)!;
  const prefs = profile.dashboard;
  const simPreset = s.presets.presets.find(p => p.id === s.simulation.presetId);
  const favorites = s.catalog.entries.filter(e => profile.favorites.includes(e.id) && !profile.hidden.includes(e.id));
  const problems = s.events.filter(e => e.level !== "info").slice(0, 5);
  const rel = (ts: number | null) => formatRelative(ts, now, t, locale);

  const proc: [string, BadgeTone] =
    d.process.running === "yes"
      ? [t("Running"), "ok"]
      : d.process.running === "no"
        ? [t("Not running"), "bad"]
        : [t("Unknown"), "neutral"];
  const pipe: [string, BadgeTone] =
    d.pipe.present === "yes"
      ? [
          t(d.pipe.names.length > 1 ? "{count} pipes found" : "{count} pipe found", { count: d.pipe.names.length }),
          "ok"
        ]
      : d.pipe.present === "no"
        ? [t("No pipe"), "bad"]
        : [t("Unknown"), "neutral"];
  const conn: [string, BadgeTone] =
    d.connection.state === "ready"
      ? [t("Connected"), "ok"]
      : d.connection.state === "error"
        ? [t("Error"), "bad"]
        : d.connection.state === "connecting"
          ? [t("Connecting…"), "warn"]
          : d.connection.state === "disabled"
            ? [t("Not configured"), "neutral"]
            : [t("Not connected"), "neutral"];
  const pub: [string, BadgeTone] =
    d.publication.state === "published"
      ? [t("Published"), "ok"]
      : d.publication.state === "failed"
        ? [t("Failed"), "bad"]
        : d.publication.state === "publishing"
          ? [t("Publishing…"), "warn"]
          : [t("Nothing published"), "neutral"];

  return (
    <>
      <PageHeader
        title={t("Dashboard")}
        description={t(
          "Current state of the Discord integration and of your local data. Every value shows where it comes from."
        )}
        actions={
          <Button
            icon={RefreshCw}
            loading={busy === "refresh"}
            onClick={() =>
              run(
                "refresh",
                () => call("discord:refresh"),
                r => t("Checked at {time}", { time: formatTime(r.process.checkedAt, locale) })
              )
            }
          >
            {t("Refresh status")}
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-6 xl:grid-cols-4">
        <Tile
          icon={MonitorCheck}
          label={t("Discord desktop app")}
          value={proc[0]}
          tone={proc[1]}
          source={t("Windows process check · {when}", { when: rel(d.process.checkedAt) })}
        />
        <Tile
          icon={Cable}
          label={t("Local RPC pipe")}
          value={pipe[0]}
          tone={pipe[1]}
          source={t("Named pipe check · {when}", { when: rel(d.pipe.checkedAt) })}
        />
        <Tile
          icon={Radio}
          label={t("Integration")}
          value={conn[0]}
          tone={conn[1]}
          source={d.connection.state === "ready" ? t("Discord READY event") : t("Requires your application ID")}
        />
        <Tile
          icon={Activity}
          label={t("Published activity")}
          value={pub[0]}
          tone={pub[1]}
          source={
            d.publication.at ? t("Discord response · {when}", { when: rel(d.publication.at) }) : t("Activity Studio")
          }
        />
      </div>

      <div className="mt-8 grid gap-8 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-8">
          <Card>
            <CardHeader
              icon={Activity}
              title={t("Activity information")}
              description={t("What this app can genuinely access about activities right now.")}
              actions={d.connection.state === "ready" ? <ModeBadge kind="live" /> : <ModeBadge kind="unsupported" />}
            />
            <div className="space-y-3 px-6 py-5 text-[13px] leading-relaxed text-muted">
              {d.connection.state === "ready" && d.connection.ready ? (
                <dl className="divide-y divide-white/[0.055]">
                  <KV label={t("Signed-in Discord user")}>{d.connection.ready.displayName ?? t("Not provided")}</KV>
                  <KV label={t("RPC version")}>{d.connection.ready.rpcVersion ?? t("Not provided")}</KV>
                  <KV label={t("Environment")}>{d.connection.ready.environment ?? t("Not provided")}</KV>
                  <KV label={t("Published by this app")}>
                    {d.publication.state === "published" ? d.publication.presetName : t("Nothing")}
                  </KV>
                </dl>
              ) : (
                <p>
                  {t(
                    "Discord's documented APIs don't let an external app read the games Discord detects, your current activities or your activity-sharing setting. Once you connect your own Discord application, this panel shows the details Discord sends in its READY event."
                  )}
                </p>
              )}
              <p className="text-faint">
                {t(
                  "Activity records in this app come from entries you add and from presets Discord accepted from Activity Studio."
                )}{" "}
                <button
                  className="text-accent-fg underline-offset-2 hover:underline"
                  onClick={() => navigate("control")}
                >
                  {t("Learn what's supported")}
                </button>
              </p>
            </div>
          </Card>

          <RotationCard />

          {simPreset && (
            <Card className="border-accent/30">
              <CardHeader
                icon={Sparkles}
                title={t("Simulating “{name}”", { name: simPreset.name })}
                description={t("Local simulation only. Nobody on Discord can see this.")}
                actions={<ModeBadge kind="simulation" />}
              />
              <div className="flex items-center justify-between px-6 py-4 text-[13px] text-muted">
                {t("Started {when}", { when: rel(s.simulation.startedAt) })}
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => navigate("studio")}>
                    {t("Open in Studio")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={Unplug}
                    onClick={() => run("stop", () => call("simulation:stop"), t("Simulation stopped"))}
                  >
                    {t("Stop")}
                  </Button>
                </div>
              </div>
            </Card>
          )}

          {prefs.showFavorites && (
            <Card>
              <CardHeader
                icon={Star}
                title={t("Favorites")}
                description={t("From the “{name}” profile. Local preferences only.", { name: profileName(profile, t) })}
                actions={<ModeBadge kind="local" />}
              />
              {favorites.length ? (
                <ul className="divide-y divide-white/[0.055]">
                  {favorites.slice(0, 8).map(e => (
                    <li key={e.id} className="flex items-center justify-between px-6 py-2.5 text-[13px]">
                      <span className="font-medium text-fg">{e.name}</span>
                      <span className="text-faint">
                        {(profile.labels[e.id] ?? []).join(" · ") || profile.entryCategory[e.id] || ""}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState
                  icon={Star}
                  title={t("No favorites yet")}
                  action={
                    <Button size="sm" onClick={() => navigate("activities")}>
                      {t("Open Activities")}
                    </Button>
                  }
                >
                  {t("Mark entries as favorites in the Activities catalogue.")}
                </EmptyState>
              )}
            </Card>
          )}

          {prefs.showRecentHistory && (
            <Card>
              <CardHeader
                icon={History}
                title={t("Recent local history")}
                description={
                  s.settings.historyEnabled
                    ? t("Studio publications and simulations, newest first.")
                    : t("History recording is turned off in Settings.")
                }
              />
              {s.catalog.history.length ? (
                <ul className="divide-y divide-white/[0.055]">
                  {s.catalog.history.slice(0, 6).map(h => (
                    <li key={h.id} className="flex items-center gap-3 px-6 py-2.5 text-[13px]">
                      <Badge tone={HISTORY_TONES[h.kind]}>{t(HISTORY_LABELS[h.kind])}</Badge>
                      <span className="min-w-0 flex-1 truncate text-fg">{h.name}</span>
                      <span className="shrink-0 text-faint" title={new Date(h.at).toISOString()}>
                        {rel(h.at)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={History} title={t("No history recorded")}>
                  {t("Simulations and publications from Activity Studio appear here.")}
                </EmptyState>
              )}
            </Card>
          )}
        </div>

        <div className="space-y-8">
          <Card>
            <CardHeader title={t("Local data")} description={t("Counts of what's stored on this computer.")} />
            <dl className="divide-y divide-white/[0.055] px-6 py-2.5">
              <KV label={t("Active profile")}>{profileName(profile, t)}</KV>
              <KV label={t("Catalogue entries")}>{s.catalog.entries.length}</KV>
              <KV label={t("Favorites (this profile)")}>{profile.favorites.length}</KV>
              <KV label={t("Hidden (this profile)")}>{profile.hidden.length}</KV>
              <KV label={t("Studio presets")}>{s.presets.presets.length}</KV>
              <KV label={t("History records")}>{s.catalog.history.length}</KV>
            </dl>
          </Card>

          {prefs.showStudioShortcut && (
            <Card className="overflow-hidden">
              <div className="bg-[radial-gradient(400px_160px_at_100%_0%,var(--accent-soft),transparent)] px-6 py-5">
                <div className="flex items-center gap-2 font-display font-semibold text-fg">
                  <Sparkles className="size-4 text-accent-fg" /> {t("Activity Studio")}
                </div>
                <p className="mt-1 text-[13px] leading-relaxed text-muted">
                  {t(
                    "Design activity cards, preview them locally, and publish through your own Discord application when connected."
                  )}
                </p>
                <div className="mt-3 flex gap-2">
                  <Button size="sm" variant="primary" onClick={() => navigate("studio")}>
                    {t("Open Studio")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => navigate("control")}>
                    {t("Set up integration")}
                  </Button>
                </div>
              </div>
            </Card>
          )}

          {prefs.showDiagnosticsSummary && (
            <Card>
              <CardHeader
                icon={Stethoscope}
                title={t("Recent warnings")}
                description={t("Warnings and errors logged in this session.")}
                actions={
                  <Button size="sm" variant="ghost" onClick={() => navigate("diagnostics")}>
                    {t("Diagnostics")}
                  </Button>
                }
              />
              {problems.length ? (
                <ul className="divide-y divide-white/[0.055]">
                  {problems.map((e, i) => (
                    <li key={i} className="px-6 py-2.5 text-[13px]">
                      <div className="flex items-center gap-2">
                        <Badge tone={e.level === "error" ? "bad" : "warn"}>{t(LEVEL_LABELS[e.level])}</Badge>
                        <span className="text-faint">{formatTime(e.at, locale)}</span>
                      </div>
                      <p className="mt-1 text-muted">{t(e.key, e.vars)}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-6 py-5 text-[13px] text-muted">{t("No warnings or errors in this session.")}</p>
              )}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
