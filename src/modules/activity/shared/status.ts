/** Runtime state reported by the main process. Every field says where it came from. */

export type Tristate = "yes" | "no" | "unknown";

export type ConnectionState = "disabled" | "idle" | "connecting" | "ready" | "closed" | "error";

export interface DiscordStatus {
  /** Named pipe \\?\pipe\discord-ipc-N present. Local OS check. */
  pipe: { present: Tristate; names: string[]; checkedAt: number | null };
  /** Discord.exe found in the Windows process list. Local OS check, only for Discord itself. */
  process: { running: Tristate; checkedAt: number | null };
  /** Result of the optional handshake probe with a deliberately invalid client ID. */
  probe: {
    result: "not-run" | "responded" | "no-response" | "unexpected" | "error";
    detail: string;
    at: number | null;
  };
  connection: {
    state: ConnectionState;
    /** Discord close/error code, when Discord sent one */
    code: number | null;
    message: string;
    at: number | null;
    /** From Discord's READY event: live data. Only display name fields are kept. */
    ready: { rpcVersion: number | null; environment: string | null; displayName: string | null } | null;
  };
  publication: PublicationStatus;
}

export interface PublicationStatus {
  state: "none" | "publishing" | "published" | "failed" | "clearing";
  presetId: string | null;
  presetName: string | null;
  /** when Discord acknowledged (published) or rejected (failed) */
  at: number | null;
  code: number | null;
  message: string;
  localOnly: { item: string; reason: string }[];
  unverified: string[];
}

export interface SimulationStatus {
  presetId: string | null;
  startedAt: number | null;
}

/** Automatic rotation of the published presence across several presets. */
export interface RotationStatus {
  active: boolean;
  presetIds: string[];
  intervalSeconds: number;
  currentIndex: number;
  /** epoch ms of the next switch, or null when idle. */
  nextAt: number | null;
}

export type CheckStatus = "passed" | "warning" | "failed" | "not-tested" | "unsupported" | "unknown";

export interface DiagnosticResult {
  id: string;
  group: "Application" | "Storage" | "Discord client" | "Integration" | "Capabilities";
  title: string;
  status: CheckStatus;
  /** what was actually checked */
  check: string;
  result: string;
  advice?: string;
}

export interface DiagnosticEvent {
  at: number;
  level: "info" | "warning" | "error";
  source: string;
  /** English text, used in exported reports */
  message: string;
  /** translation key and values, used to show the message in the UI language */
  key: string;
  vars?: Record<string, string | number>;
}

export interface StorageHealth {
  file: string;
  state: "ok" | "created" | "recovered" | "migrated" | "write-error";
  /** English text, used in exported reports */
  detail: string;
  key: string;
  vars?: Record<string, string | number>;
  at: number;
}

export interface AppInfo {
  name: string;
  version: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  arch: string;
  packaged: boolean;
  dataPath: string;
  loginItemSupported: boolean;
}

export const initialPublication = (): PublicationStatus => ({
  state: "none",
  presetId: null,
  presetName: null,
  at: null,
  code: null,
  message: "",
  localOnly: [],
  unverified: []
});

export const initialDiscordStatus = (): DiscordStatus => ({
  pipe: { present: "unknown", names: [], checkedAt: null },
  process: { running: "unknown", checkedAt: null },
  probe: { result: "not-run", detail: "", at: null },
  connection: { state: "disabled", code: null, message: "", at: null, ready: null },
  publication: initialPublication()
});
