import { execFile } from "node:child_process";
import { EventEmitter } from "node:events";

import { en, LOCALES, type T } from "@activity-shared/i18n";
import { buildActivity, validatePreset } from "@activity-shared/templates";
import { initialDiscordStatus, initialPublication, type DiscordStatus, type Tristate } from "@activity-shared/status";

import type { AppState } from "../services/appState";
import { DiscordIpcClient, listDiscordPipes, pipePath, probeRpcServer, RpcError } from "./discordIpcClient";
import { N_ } from "@activity-shared/i18n";

const DISCORD_IMAGES = ["Discord.exe", "DiscordPTB.exe", "DiscordCanary.exe"];

/** Checks only for Discord's own executables, one filtered query per name. No other processes are inspected. */
export function isDiscordProcessRunning(): Promise<Tristate> {
  if (process.platform !== "win32") return Promise.resolve("unknown");
  const query = (image: string) =>
    new Promise<Tristate>(resolve => {
      execFile(
        "tasklist",
        ["/FI", `IMAGENAME eq ${image}`, "/FO", "CSV", "/NH"],
        { windowsHide: true, timeout: 5000 },
        (err, stdout) => {
          if (err) return resolve("unknown");
          resolve(stdout.toLowerCase().includes(`"${image.toLowerCase()}"`) ? "yes" : "no");
        }
      );
    });
  return Promise.all(DISCORD_IMAGES.map(query)).then(r =>
    r.includes("yes") ? "yes" : r.every(x => x === "unknown") ? "unknown" : "no"
  );
}

export interface DiscordServiceDeps {
  listPipes?: () => string[];
  pathFor?: (name: string) => string;
  processCheck?: () => Promise<Tristate>;
  createClient?: () => DiscordIpcClient;
  notify?: (title: string, body: string) => void;
  now?: () => number;
}

/**
 * Mode B ("Supported Discord integration"). Publishes only via documented SET_ACTIVITY over local IPC.
 * A publication counts as "published" only when Discord answers the command without an ERROR event.
 */
export class DiscordService extends EventEmitter<{ changed: [] }> {
  status: DiscordStatus = initialDiscordStatus();
  private client: DiscordIpcClient | null = null;
  private readonly listPipes: () => string[];
  private readonly pathFor: (name: string) => string;
  private readonly processCheck: () => Promise<Tristate>;
  private readonly createClient: () => DiscordIpcClient;
  private readonly notify: (title: string, body: string) => void;
  private readonly now: () => number;

  constructor(
    private readonly state: AppState,
    deps: DiscordServiceDeps = {}
  ) {
    super();
    this.listPipes = deps.listPipes ?? listDiscordPipes;
    this.pathFor = deps.pathFor ?? pipePath;
    this.processCheck = deps.processCheck ?? isDiscordProcessRunning;
    this.createClient = deps.createClient ?? (() => new DiscordIpcClient());
    this.notify = deps.notify ?? (() => {});
    this.now = deps.now ?? Date.now;
    this.status.connection.state = state.settings.discordClientId ? "idle" : "disabled";
  }

  private set(patch: Partial<DiscordStatus>) {
    this.status = { ...this.status, ...patch };
    this.emit("changed");
  }

  async refresh(): Promise<DiscordStatus> {
    const names = this.listPipes();
    const running = await this.processCheck();
    this.set({
      pipe: {
        present: process.platform === "win32" || names.length ? (names.length ? "yes" : "no") : "unknown",
        names,
        checkedAt: this.now()
      },
      process: { running, checkedAt: this.now() }
    });
    return this.status;
  }

  async probe(): Promise<DiscordStatus> {
    const [name] = this.listPipes();
    if (!name) {
      this.set({
        probe: {
          result: "no-response",
          detail: this.t("No discord-ipc pipe exists, so there was nothing to probe."),
          at: this.now()
        }
      });
      return this.status;
    }
    try {
      const r = await probeRpcServer(this.pathFor(name));
      const result = r.ready ? "unexpected" : r.responded ? "responded" : "no-response";
      const detail = r.responded
        ? this.t('Discord answered the handshake on {pipe} with code {code}: "{message}".', {
            pipe: name,
            code: r.code ?? "?",
            message: r.message
          })
        : this.t("No protocol response on {pipe}: {message}", { pipe: name, message: r.message });
      this.set({ probe: { result, detail, at: this.now() } });
    } catch (e) {
      this.set({ probe: { result: "error", detail: (e as Error).message, at: this.now() } });
    }
    return this.status;
  }

  /** Handshake with the user's own application ID. Succeeds only on Discord's READY event. */
  async connect(): Promise<DiscordStatus> {
    const clientId = this.state.settings.discordClientId;
    if (!clientId) {
      this.setConnection({
        state: "disabled",
        code: null,
        message: this.t("Add your Discord application ID in Activity Control first."),
        ready: null
      });
      return this.status;
    }
    const names = this.listPipes();
    if (!names.length) {
      this.setConnection({
        state: "error",
        code: null,
        message: this.t("Discord doesn't seem to be running: no discord-ipc pipe was found."),
        ready: null
      });
      return this.status;
    }

    this.disconnectQuietly();
    this.setConnection({
      state: "connecting",
      code: null,
      message: this.t("Waiting for Discord's READY event…"),
      ready: null
    });

    let lastError: RpcError | null = null;
    for (const name of names) {
      const client = this.createClient();
      try {
        const ready = await client.connect(this.pathFor(name), clientId);
        this.client = client;
        client.on("close", info => {
          if (this.client !== client) return;
          this.client = null;
          this.setConnection({ state: "closed", code: info.code, message: info.message, ready: null });
          if (this.status.publication.state === "published")
            this.set({
              publication: {
                ...this.status.publication,
                state: "none",
                message: this.t("Connection closed; Discord normally clears the activity of a disconnected app.")
              }
            });
          this.state.log("warning", "discord", "Connection closed ({code}): {message}", {
            code: info.code ?? "—",
            message: info.message
          });
          if (this.state.settings.notifications && this.state.activeProfile.notificationPrefs.onDiscordDisconnect)
            this.notify(this.t("Discord disconnected"), info.message);
        });
        this.setConnection({
          state: "ready",
          code: null,
          message: this.t("Connected on {pipe}.", { pipe: name }),
          ready
        });
        this.state.log("info", "discord", "READY received on {pipe} (RPC v{version}).", {
          pipe: name,
          version: ready.rpcVersion ?? "?"
        });
        return this.status;
      } catch (e) {
        lastError = e instanceof RpcError ? e : new RpcError(null, String(e));
        client.destroy();
        // Discord refused this client ID: other pipes belong to the same client, so stop here
        if (lastError.code !== null) break;
      }
    }
    const message = describeClose(lastError, this.t);
    this.setConnection({ state: "error", code: lastError?.code ?? null, message, ready: null });
    this.state.log("error", "discord", "Connection failed: {message}", { message: describeClose(lastError) });
    return this.status;
  }

  disconnect(): DiscordStatus {
    this.disconnectQuietly();
    this.setConnection({
      state: this.state.settings.discordClientId ? "idle" : "disabled",
      code: null,
      message: this.t("Disconnected by you."),
      ready: null
    });
    this.set({ publication: initialPublication() });
    return this.status;
  }

  private disconnectQuietly() {
    const c = this.client;
    this.client = null;
    c?.destroy();
  }

  private setConnection(c: Omit<DiscordStatus["connection"], "at">) {
    this.set({ connection: { ...c, at: this.now() } });
  }

  async publish(presetId: string): Promise<DiscordStatus> {
    const preset = this.state.preset(presetId);
    const base = { ...initialPublication(), presetId, presetName: preset.name };

    const issues = validatePreset(preset, this.state.presets.lists, this.t);
    if (issues.length) {
      this.set({
        publication: {
          ...base,
          state: "failed",
          at: this.now(),
          message: this.t("Fix the preset first: {issue}.", { issue: issues[0]!.message })
        }
      });
      return this.status;
    }
    if (!this.client?.connected) {
      // No fallback to simulation: the failure is reported as-is.
      this.set({
        publication: {
          ...base,
          state: "failed",
          at: this.now(),
          message: this.t("Not connected to Discord. Connect in Activity Control, then publish again.")
        }
      });
      return this.status;
    }

    // text is sent in the user's language (e.g. translated Valorant ranks)
    const built = buildActivity(preset, this.now(), this.t, LOCALES[this.state.settings.language]);
    this.set({
      publication: { ...base, state: "publishing", localOnly: built.localOnly, unverified: built.unverified }
    });
    try {
      await this.client.request("SET_ACTIVITY", { pid: process.pid, activity: built.activity });
      const at = this.now();
      this.set({
        publication: {
          ...base,
          state: "published",
          at,
          message: this.t("Discord accepted the SET_ACTIVITY command."),
          localOnly: built.localOnly,
          unverified: built.unverified
        }
      });
      await this.state.recordStudioObservation(preset, at);
      await this.state.addHistory({
        kind: "published",
        name: preset.name,
        presetId,
        detail: N_("Accepted by Discord.")
      });
      this.state.log("info", "discord", 'Published "{name}".', { name: preset.name });
    } catch (e) {
      const err = e instanceof RpcError ? e : new RpcError(null, String(e));
      this.set({
        publication: {
          ...base,
          state: "failed",
          at: this.now(),
          code: err.code,
          message: describeClose(err, this.t),
          localOnly: built.localOnly,
          unverified: built.unverified
        }
      });
      await this.state.addHistory({
        kind: "publish-failed",
        name: preset.name,
        presetId,
        detail: `${err.code ?? ""} ${err.message}`.trim()
      });
      this.state.log("error", "discord", 'Publishing "{name}" failed: {message}', {
        name: preset.name,
        message: describeClose(err)
      });
      if (this.state.settings.notifications && this.state.activeProfile.notificationPrefs.onPublishFailure)
        this.notify(this.t("Publishing failed"), describeClose(err, this.t));
    }
    return this.status;
  }

  /** SET_ACTIVITY without an activity. The RPC docs don't describe clearing, so Discord's answer decides the outcome. */
  async clear(): Promise<DiscordStatus> {
    if (!this.client?.connected) {
      this.set({ publication: { ...initialPublication(), message: this.t("Not connected; nothing to clear.") } });
      return this.status;
    }
    const prev = this.status.publication;
    this.set({ publication: { ...prev, state: "clearing" } });
    try {
      await this.client.request("SET_ACTIVITY", { pid: process.pid });
      this.set({
        publication: { ...initialPublication(), at: this.now(), message: this.t("Discord accepted the clear request.") }
      });
      await this.state.addHistory({
        kind: "cleared",
        name: prev.presetName ?? "Activity",
        presetId: prev.presetId,
        detail: ""
      });
    } catch (e) {
      const err = e instanceof RpcError ? e : new RpcError(null, String(e));
      this.set({
        publication: {
          ...prev,
          state: "failed",
          at: this.now(),
          code: err.code,
          message: this.t("Clearing failed: {message}", { message: describeClose(err, this.t) })
        }
      });
    }
    return this.status;
  }

  onClientIdChanged() {
    this.disconnectQuietly();
    this.setConnection({
      state: this.state.settings.discordClientId ? "idle" : "disabled",
      code: null,
      message: "",
      ready: null
    });
    this.set({ publication: initialPublication() });
  }

  dispose() {
    this.disconnectQuietly();
  }

  private get t(): T {
    return this.state.t;
  }
}

/** Human-readable explanation of Discord's documented / observed codes. */
export function describeClose(err: RpcError | null, t: T = en): string {
  if (!err) return t("Unknown error");
  switch (err.code) {
    case 4000:
      return t("Discord rejected the application ID (4000 {message}). Check the ID in your Developer Portal.", {
        message: err.message
      });
    case 4006:
      return t("Discord requires authorization for this command (4006 {message}). This app does not perform OAuth.", {
        message: err.message
      });
    case null:
      return err.message;
    default:
      return `${err.code} ${err.message}`;
  }
}
