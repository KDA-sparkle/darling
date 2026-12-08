import { randomBytes } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { en, type T } from "@activity-shared/i18n";
import { redact } from "@activity-shared/redact";
import type { AppInfo, CheckStatus, DiagnosticResult, DiscordStatus } from "@activity-shared/status";

import type { AppState } from "./appState";
import { N_ } from "@activity-shared/i18n";

const STORAGE_FILES = ["config.json", "catalog.json", "profiles.json", "presets.json"];

export async function checkWritable(dir: string): Promise<{ ok: boolean; detail: string }> {
  const probe = join(dir, `.write-test-${randomBytes(4).toString("hex")}`);
  try {
    await writeFile(probe, "ok");
    await rm(probe, { force: true });
    return { ok: true, detail: N_("A temporary file was written and removed.") };
  } catch (e) {
    return { ok: false, detail: (e as Error).message };
  }
}

export const STATUS_LABELS: Record<CheckStatus, string> = {
  passed: N_("Passed"),
  warning: N_("Warning"),
  failed: N_("Failed"),
  "not-tested": N_("Not tested"),
  unsupported: N_("Unsupported"),
  unknown: N_("Unknown")
};

/** Runs every check. Texts are produced in the UI language; `group` stays an English key. */
export async function runDiagnostics(
  state: AppState,
  discord: DiscordStatus,
  info: AppInfo
): Promise<DiagnosticResult[]> {
  const r: DiagnosticResult[] = [];
  const s = state.settings;
  const t = state.t;

  r.push({
    id: "app-version",
    group: "Application",
    title: t("Application runtime"),
    status: "passed",
    check: t("Read version information from Electron."),
    result:
      `v${info.version} · Electron ${info.electron} · ${info.platform}/${info.arch}` +
      (info.packaged ? "" : ` · ${t("development build")}`)
  });

  r.push({
    id: "app-login-item",
    group: "Application",
    title: t("Start with Windows"),
    status: info.loginItemSupported ? "passed" : s.startWithWindows ? "warning" : "not-tested",
    check: t("Whether the login item can be registered for this build."),
    result: info.loginItemSupported
      ? t(s.startWithWindows ? "Supported. Currently enabled." : "Supported. Currently disabled.")
      : t("Only available in the installed app, not in development builds."),
    advice:
      !info.loginItemSupported && s.startWithWindows ? t("Install the packaged app to use this option.") : undefined
  });

  const writable = await checkWritable(state.dataDir);
  r.push({
    id: "storage-writable",
    group: "Storage",
    title: t("Data folder is writable"),
    status: writable.ok ? "passed" : "failed",
    check: t("Write and delete a temporary file in the data folder."),
    result: t(writable.detail),
    advice: writable.ok ? undefined : t("Check folder permissions or free disk space.")
  });

  for (const file of STORAGE_FILES) {
    const h = state.storage.get(file);
    const status = !h
      ? "unknown"
      : h.state === "recovered"
        ? "warning"
        : h.state === "write-error"
          ? "failed"
          : "passed";
    r.push({
      id: `storage-${file}`,
      group: "Storage",
      title: file,
      status,
      check: t("Parse and validate the file against its schema at startup and on every save."),
      result: h ? t(h.key, h.vars) : t("No load result recorded."),
      advice:
        h?.state === "recovered"
          ? t("The damaged file was kept next to the original with a .corrupt suffix. You can inspect or delete it.")
          : undefined
    });
  }

  const win = info.platform === "win32";
  r.push({
    id: "discord-process",
    group: "Discord client",
    title: t("Discord desktop app running"),
    status:
      discord.process.running === "yes"
        ? "passed"
        : discord.process.running === "no"
          ? "warning"
          : win
            ? "unknown"
            : "unsupported",
    check: t("Query Windows for Discord.exe, DiscordPTB.exe and DiscordCanary.exe only."),
    result:
      discord.process.running === "yes"
        ? t("A Discord process is running.")
        : discord.process.running === "no"
          ? t("No Discord process found.")
          : t("Could not determine."),
    advice: discord.process.running === "no" ? t("Start the Discord desktop app.") : undefined
  });

  r.push({
    id: "discord-pipe",
    group: "Discord client",
    title: t("Local RPC pipe"),
    status: discord.pipe.present === "yes" ? "passed" : discord.pipe.present === "no" ? "failed" : "unknown",
    check: t("Look for {path}.", { path: "\\\\?\\pipe\\discord-ipc-0…9" }),
    result: discord.pipe.names.length
      ? t("Found: {names}", { names: discord.pipe.names.join(", ") })
      : t("No discord-ipc pipe found."),
    advice:
      discord.pipe.present === "no"
        ? t("The desktop app creates this pipe. The browser version of Discord does not.")
        : undefined
  });

  r.push({
    id: "discord-probe",
    group: "Integration",
    title: t("RPC server answers the protocol"),
    status:
      discord.probe.result === "responded"
        ? "passed"
        : discord.probe.result === "not-run"
          ? "not-tested"
          : discord.probe.result === "unexpected"
            ? "warning"
            : "failed",
    check: t("Send a documented HANDSHAKE with an invalid client ID and expect Discord to answer with a CLOSE frame."),
    result: discord.probe.detail || t("Not run yet.")
  });

  r.push({
    id: "integration-client-id",
    group: "Integration",
    title: t("Application ID configured"),
    status: s.discordClientId ? "passed" : "not-tested",
    check: t("Whether you saved an application ID from the Discord Developer Portal."),
    result: s.discordClientId
      ? t("An application ID is configured.")
      : t("Not configured. Publishing (mode B) is unavailable; local simulation still works."),
    advice: s.discordClientId
      ? undefined
      : t("Create an application in the Developer Portal and paste its Application ID in Activity Control.")
  });

  const c = discord.connection;
  r.push({
    id: "integration-connection",
    group: "Integration",
    title: t("Handshake with your application"),
    status:
      c.state === "ready" ? "passed" : c.state === "error" ? "failed" : c.state === "closed" ? "warning" : "not-tested",
    check: t("Connect with your application ID and wait for Discord's READY event."),
    result:
      c.state === "ready"
        ? t("READY received (RPC v{version}, {environment} environment).", {
            version: c.ready?.rpcVersion ?? "?",
            environment: c.ready?.environment ?? t("unknown")
          })
        : c.message || t("Not connected."),
    advice:
      c.code === 4000
        ? t("Discord rejected the ID. Copy the Application ID (not the public key) from the Developer Portal.")
        : undefined
  });

  const p = discord.publication;
  r.push({
    id: "integration-publish",
    group: "Integration",
    title: t("Last publication"),
    status: p.state === "published" ? "passed" : p.state === "failed" ? "failed" : "not-tested",
    check: t("Discord's response to the most recent SET_ACTIVITY command."),
    result:
      p.state === "none" ? t("Nothing published in this session.") : `${p.presetName ?? t("Preset")}: ${p.message}`,
    advice:
      p.code === 4006
        ? t(
            "Discord required authorization. This app does not implement OAuth, so publishing isn't available with this application."
          )
        : undefined
  });

  const unsupported: [string, string, string][] = [
    [
      "cap-detected-games",
      N_("List games Discord detects"),
      N_("No documented RPC command exposes the client's game detection.")
    ],
    [
      "cap-sharing-read",
      N_("Read the global activity sharing setting"),
      N_("Not exposed by RPC, the Social SDK or the public API.")
    ],
    [
      "cap-sharing-write",
      N_("Change the global activity sharing setting"),
      N_("No supported write method. Use Discord's own settings.")
    ],
    ["cap-per-game", N_("Per-game broadcast visibility"), N_("Only Discord's Registered Games settings control this.")],
    [
      "cap-streaming",
      N_("Publish a Streaming activity"),
      N_("SET_ACTIVITY only accepts Playing, Listening, Watching and Competing.")
    ],
    ["cap-local-images", N_("Publish local image files"), N_("Discord needs an uploaded asset key or a public URL.")],
    [
      "cap-live-data",
      N_("Live Spotify / Twitch / Riot data (mode C)"),
      N_("Not implemented. These services need their own OAuth apps.")
    ]
  ];
  for (const [id, title, result] of unsupported)
    r.push({
      id,
      group: "Capabilities",
      title: t(title),
      status: "unsupported",
      check: t("Reviewed against official documentation."),
      result: t(result)
    });

  return r;
}

export function buildReport(results: DiagnosticResult[], discord: DiscordStatus, state: AppState, info: AppInfo) {
  const s = state.settings;
  const raw = {
    generatedAt: new Date().toISOString(),
    app: { ...info, dataPath: info.dataPath },
    settings: {
      theme: s.theme,
      accent: s.accent,
      startMinimized: s.startMinimized,
      startWithWindows: s.startWithWindows,
      minimizeToTray: s.minimizeToTray,
      notifications: s.notifications,
      historyEnabled: s.historyEnabled,
      remoteImagePreviews: s.remoteImagePreviews,
      applicationIdConfigured: !!s.discordClientId
    },
    counts: {
      catalogEntries: state.catalog.entries.length,
      history: state.catalog.history.length,
      profiles: state.profiles.profiles.length,
      presets: state.presets.presets.length
    },
    discord: {
      pipe: discord.pipe,
      process: discord.process,
      probe: discord.probe,
      connection: {
        state: discord.connection.state,
        code: discord.connection.code,
        message: discord.connection.message,
        rpcVersion: discord.connection.ready?.rpcVersion ?? null
      },
      publication: {
        state: discord.publication.state,
        code: discord.publication.code,
        message: discord.publication.message
      }
    },
    checks: results,
    recentEvents: state.events.slice(0, 50)
  };
  return redact(raw);
}

export function reportToText(report: ReturnType<typeof buildReport>, t: T = en) {
  const lines = [
    t("Discord Activity Manager — diagnostic report"),
    t("Generated: {date}", { date: report.generatedAt }),
    t("Version: {version} (Electron {electron}, {platform}/{arch})", {
      version: report.app.version,
      electron: report.app.electron,
      platform: report.app.platform,
      arch: report.app.arch
    }),
    ""
  ];
  let group = "";
  for (const c of report.checks) {
    if (c.group !== group) lines.push(`[${t((group = c.group))}]`);
    lines.push(`- ${t(STATUS_LABELS[c.status]).toUpperCase().padEnd(13)} ${c.title}: ${c.result}`);
    if (c.advice) lines.push(`    → ${c.advice}`);
  }
  lines.push("", `[${t("Recent events")}]`);
  for (const e of report.recentEvents)
    lines.push(`- ${new Date(e.at).toISOString()} ${e.level} ${e.source}: ${t(e.key, e.vars)}`);
  lines.push("", t("This report contains no tokens, passwords, cookies or account identifiers."));
  return lines.join("\n");
}
