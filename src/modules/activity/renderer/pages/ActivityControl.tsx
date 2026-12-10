import {
  BookOpen,
  ExternalLink,
  KeyRound,
  Plug,
  PlugZap,
  Radar,
  RotateCcw,
  ShieldOff,
  SlidersHorizontal,
  Unplug
} from "lucide-react";
import { useState } from "react";

import type { ConnectionState } from "@activity-shared/status";

import type { PageId } from "../components/layout/Shell";
import { Field, Input, Switch } from "../components/ui/form";
import { Badge, Button, Callout, Card, CardHeader, KV, ModeBadge, PageHeader } from "../components/ui/primitives";
import { formatDateTime } from "../lib/format";
import { profileName } from "../lib/labels";
import { call, useAction, useApp, useLocale, useSnapshot, useT } from "../lib/store";
import { N_ } from "@activity-shared/i18n";

const ROWS: [string, string, "unsupported" | "local" | "supported"][] = [
  [
    N_("Read the global activity-sharing setting"),
    N_("No documented RPC command, Social SDK method or public API exposes it."),
    "unsupported"
  ],
  [
    N_("Change the global activity-sharing setting"),
    N_("No supported write method exists. This app won't modify Discord's files."),
    "unsupported"
  ],
  [
    N_("Hide a game from what Discord broadcasts"),
    N_("Only Discord's own Registered Games / Activity Privacy settings can do this."),
    "unsupported"
  ],
  [
    N_("Hide, favorite, label and categorize entries in this app"),
    N_("Stored in the active profile. Affects this app only."),
    "local"
  ],
  [
    N_("Publish your own Rich Presence"),
    N_("Documented SET_ACTIVITY command, using your own Discord application."),
    "supported"
  ]
];

export const CONNECTION_LABELS: Record<ConnectionState, string> = {
  disabled: N_("Not configured"),
  idle: N_("Not connected"),
  connecting: N_("Connecting…"),
  ready: N_("Connected"),
  closed: N_("Closed"),
  error: N_("Error")
};

export function ActivityControlPage({ navigate }: { navigate(p: PageId): void }) {
  const s = useSnapshot();
  const t = useT();
  const locale = useLocale();
  const { confirm } = useApp();
  const { run, busy } = useAction();
  const d = s.discord;
  const [clientId, setClientId] = useState(s.settings.discordClientId ?? "");
  const invalid = clientId !== "" && !/^\d{17,20}$/.test(clientId);
  const profile = s.profiles.profiles.find(p => p.id === s.profiles.activeProfileId)!;
  const pName = profileName(profile, t);
  const ready = d.connection.state === "ready";

  return (
    <>
      <PageHeader
        title={t("Activity Control")}
        description={t(
          "What this app can and can't control. Nothing here pretends to change a Discord setting it has no supported access to."
        )}
      />

      <div className="grid gap-8 lg:grid-cols-2">
        <Card>
          <CardHeader
            icon={ShieldOff}
            title={t("Global activity sharing")}
            description={t("Discord's “Share your detected activities with others” setting.")}
            actions={<ModeBadge kind="unsupported" />}
          />
          <div className="space-y-4 px-6 py-5 text-[13px] leading-relaxed text-muted">
            <dl className="divide-y divide-white/[0.055]">
              <KV label={t("Current value")}>
                <Badge>{t("Unknown")}</Badge>
              </KV>
              <KV label={t("Can this app read it?")}>{t("No")}</KV>
              <KV label={t("Can this app change it?")}>{t("No")}</KV>
            </dl>
            <p>
              {t(
                "No documented API gives an external app access to this setting, so the app doesn't show a toggle for it. A toggle here could only change this window, not Discord. To change it, open Discord and go to"
              )}{" "}
              <span className="font-medium text-fg">{t("User Settings → Activity Privacy")}</span>.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                icon={ExternalLink}
                onClick={() => run("open", () => call("app:openExternal", { target: "discordApp" }))}
              >
                {t("Open Discord")}
              </Button>
              <Button
                variant="ghost"
                icon={BookOpen}
                onClick={() => run("docs", () => call("app:openExternal", { target: "docsRpc" }))}
              >
                {t("RPC documentation")}
              </Button>
            </div>
            <p className="text-[12px] text-faint">
              {t(
                "“Open Discord” uses the discord:// link registered by the Discord desktop app. It opens the app, not a specific settings page."
              )}
            </p>
          </div>
        </Card>

        <Card>
          <CardHeader
            icon={KeyRound}
            title={t("Discord integration")}
            description={t(
              "Connects to Discord's local RPC with your own application. Required for publishing from Activity Studio."
            )}
            actions={
              ready ? (
                <ModeBadge kind="connected" />
              ) : d.connection.state === "error" ? (
                <ModeBadge kind="error" />
              ) : (
                <Badge>{t(d.connection.state === "disabled" ? N_("Not configured") : N_("Not connected"))}</Badge>
              )
            }
          />
          <div className="space-y-4 px-6 py-5">
            <Field
              label={t("Application ID")}
              htmlFor="client-id"
              error={invalid ? t("An application ID is a 17-20 digit number") : undefined}
              hint={t(
                "Create an application in the Discord Developer Portal and copy its Application ID. It's a public identifier, not a password. Discord shows this application's name as the activity title."
              )}
            >
              <div className="flex gap-2">
                <Input
                  id="client-id"
                  value={clientId}
                  inputMode="numeric"
                  invalid={invalid}
                  onChange={e => setClientId(e.target.value.trim())}
                  placeholder={t("e.g. {example}", { example: "1234567890123456789" })}
                />
                <Button
                  variant="primary"
                  disabled={invalid || clientId === (s.settings.discordClientId ?? "")}
                  loading={busy === "save"}
                  onClick={() =>
                    run(
                      "save",
                      () => call("settings:update", { discordClientId: clientId || null }),
                      clientId ? t("Application ID saved") : t("Application ID removed")
                    )
                  }
                >
                  {t("Save")}
                </Button>
              </div>
            </Field>
            <Button
              size="sm"
              variant="ghost"
              icon={ExternalLink}
              onClick={() => run("portal", () => call("app:openExternal", { target: "developerPortal" }))}
            >
              {t("Open Developer Portal")}
            </Button>
            <Switch
              label={t("Connect automatically at startup")}
              description={t("Only when an application ID is saved. The app never connects without one.")}
              checked={s.settings.discordAutoConnect}
              disabled={!s.settings.discordClientId}
              onChange={v => run("auto", () => call("settings:update", { discordAutoConnect: v }))}
            />
            <div className="flex flex-wrap gap-2">
              {ready ? (
                <Button icon={Unplug} onClick={() => run("disc", () => call("discord:disconnect"), t("Disconnected"))}>
                  {t("Disconnect")}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={Plug}
                  disabled={!s.settings.discordClientId}
                  loading={busy === "conn" || d.connection.state === "connecting"}
                  onClick={() =>
                    run(
                      "conn",
                      () => call("discord:connect"),
                      r => (r.connection.state === "ready" ? t("Connected: Discord sent READY") : null)
                    )
                  }
                >
                  {t("Connect")}
                </Button>
              )}
              <Button icon={Radar} loading={busy === "probe"} onClick={() => run("probe", () => call("discord:probe"))}>
                {t("Test RPC server")}
              </Button>
            </div>
            <dl className="divide-y divide-white/[0.055] rounded-lg border border-white/10 bg-white/[0.04] px-4 py-1">
              <KV label={t("Connection")}>{t(CONNECTION_LABELS[d.connection.state])}</KV>
              {d.connection.code !== null && <KV label={t("Discord code")}>{d.connection.code}</KV>}
              {d.connection.message && <KV label={t("Message")}>{d.connection.message}</KV>}
              {ready && <KV label={t("User (from READY)")}>{d.connection.ready?.displayName ?? t("Not provided")}</KV>}
              <KV label={t("Server test")}>{d.probe.result === "not-run" ? t("Not run") : d.probe.detail}</KV>
              <KV label={t("Last change")}>{formatDateTime(d.connection.at, locale)}</KV>
            </dl>
            {d.connection.state === "error" && (
              <Callout tone="bad" title={t("Connection failed")}>
                {d.connection.message}
              </Callout>
            )}
          </div>
        </Card>
      </div>

      <Card className="mt-8">
        <CardHeader
          icon={SlidersHorizontal}
          title={t("Per-game preferences")}
          description={t(
            "Local preferences in the “{name}” profile. They change what this app shows, never what Discord broadcasts.",
            { name: pName }
          )}
          actions={<ModeBadge kind="local" />}
        />
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-5 text-[13px] text-muted">
          <div className="flex gap-6">
            <span>
              <span className="font-semibold text-fg">{profile.favorites.length}</span> {t("favorites")}
            </span>
            <span>
              <span className="font-semibold text-fg">{profile.hidden.length}</span> {t("hidden")}
            </span>
            <span>
              <span className="font-semibold text-fg">{Object.keys(profile.labels).length}</span> {t("labeled")}
            </span>
            <span>
              <span className="font-semibold text-fg">{profile.categories.length}</span> {t("categories")}
            </span>
          </div>
          <div className="flex gap-2">
            <Button onClick={() => navigate("activities")}>{t("Edit in Activities")}</Button>
            <Button
              variant="danger"
              icon={RotateCcw}
              onClick={async () => {
                if (
                  await confirm({
                    title: t("Restore defaults for “{name}”?", { name: pName }),
                    body: t(
                      "Favorites, hidden entries, labels, categories and dashboard options of this profile return to their defaults."
                    ),
                    confirmLabel: t("Restore defaults"),
                    danger: true
                  })
                )
                  void run("reset", () => call("profile:reset", { id: profile.id }), t("Profile restored to defaults"));
              }}
            >
              {t("Restore default preferences")}
            </Button>
          </div>
        </div>
      </Card>

      <Card className="mt-8">
        <CardHeader
          icon={PlugZap}
          title={t("Capability summary")}
          description={t(
            "Based on Discord's official documentation and checked against the running client where possible."
          )}
        />
        <ul className="divide-y divide-white/[0.055]">
          {ROWS.map(([title, detail, kind]) => (
            <li key={title} className="flex items-center gap-4 px-6 py-4 text-[13px]">
              <div className="min-w-0 flex-1">
                <div className="font-medium text-fg">{t(title)}</div>
                <div className="text-muted">{t(detail)}</div>
              </div>
              {kind === "unsupported" ? (
                <ModeBadge kind="unsupported" />
              ) : kind === "local" ? (
                <ModeBadge kind="local" />
              ) : (
                <Badge tone={ready ? "ok" : "neutral"}>{ready ? t("Available") : t("Needs connection")}</Badge>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
