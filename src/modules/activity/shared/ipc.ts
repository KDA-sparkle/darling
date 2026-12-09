import { z } from "zod";

import {
  categorySchema,
  dashboardPrefsSchema,
  entryPatchSchema,
  idSchema,
  labelSchema,
  newEntryInputSchema,
  notificationPrefsSchema,
  presetSchema,
  settingsPatchSchema,
  studioListsSchema,
  templateIdSchema,
  type CatalogEntry,
  type CatalogFile,
  type Preset,
  type PresetsFile,
  type ProfilesFile,
  type Settings
} from "./schemas";
import type {
  AppInfo,
  DiagnosticEvent,
  DiagnosticResult,
  DiscordStatus,
  RotationStatus,
  SimulationStatus,
  StorageHealth
} from "./status";

/** External destinations the app may open. The renderer sends only the key, never a URL. */
export const EXTERNAL_LINKS = {
  discordApp: "discord://-/",
  developerPortal: "https://discord.com/developers/applications",
  docsRpc: "https://docs.discord.com/developers/topics/rpc",
  docsRichPresence: "https://docs.discord.com/developers/rich-presence/overview",
  docsActivityObject: "https://docs.discord.com/developers/events/gateway-events#activity-object"
} as const;
export type ExternalLinkId = keyof typeof EXTERNAL_LINKS;
export const externalLinkIdSchema = z.enum(Object.keys(EXTERNAL_LINKS) as [ExternalLinkId, ...ExternalLinkId[]]);

export interface AppSnapshot {
  settings: Settings;
  profiles: ProfilesFile;
  catalog: CatalogFile;
  presets: PresetsFile;
  discord: DiscordStatus;
  simulation: SimulationStatus;
  rotation: RotationStatus;
  storage: StorageHealth[];
  events: DiagnosticEvent[];
  info: AppInfo;
  /** state of our own frameless window, for the custom window controls */
  window: { maximized: boolean };
}

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string };

export interface FileOpResult {
  completed: boolean;
  message: string;
}

const empty = z.undefined();

/** Every invoke channel with its input schema. The main process validates inputs against these. */
export const IPC = {
  "state:get": empty,

  "settings:update": settingsPatchSchema,
  "settings:export": empty,
  "settings:import": empty,
  "settings:reset": empty,

  "catalog:add": newEntryInputSchema,
  "catalog:update": z.object({ id: idSchema, patch: entryPatchSchema }).strict(),
  "catalog:remove": z.object({ id: idSchema }).strict(),
  "catalog:clearHistory": empty,

  "profile:create": z.object({ name: z.string().trim().min(1).max(40) }).strict(),
  "profile:rename": z.object({ id: idSchema, name: z.string().trim().min(1).max(40) }).strict(),
  "profile:duplicate": z.object({ id: idSchema }).strict(),
  "profile:switch": z.object({ id: idSchema }).strict(),
  "profile:update": z
    .object({
      id: idSchema,
      dashboard: dashboardPrefsSchema.partial().strict().optional(),
      notificationPrefs: notificationPrefsSchema.partial().strict().optional(),
      categories: z.array(categorySchema).max(50).optional()
    })
    .strict(),
  "profile:entryPrefs": z
    .object({
      entryId: idSchema,
      favorite: z.boolean().optional(),
      hidden: z.boolean().optional(),
      labels: z.array(labelSchema).max(8).optional(),
      category: categorySchema.nullable().optional()
    })
    .strict(),
  "profile:resetEntry": z.object({ entryId: idSchema }).strict(),
  "profile:reset": z.object({ id: idSchema }).strict(),
  "profile:delete": z.object({ id: idSchema }).strict(),
  "profile:export": z.object({ id: idSchema }).strict(),
  "profile:import": empty,

  "presets:create": z
    .object({ template: templateIdSchema, name: z.string().trim().min(1).max(60).optional() })
    .strict(),
  "presets:save": presetSchema,
  "presets:duplicate": z.object({ id: idSchema }).strict(),
  "presets:delete": z.object({ id: idSchema }).strict(),
  "presets:export": z.object({ ids: z.array(idSchema).min(1).max(500) }).strict(),
  "presets:import": empty,
  "presets:updateLists": studioListsSchema,
  "assets:import": empty,

  "simulation:start": z.object({ presetId: idSchema }).strict(),
  "simulation:stop": empty,

  "rotation:start": z
    .object({
      presetIds: z.array(idSchema).min(1).max(50),
      intervalSeconds: z.number().int().min(15).max(86_400)
    })
    .strict(),
  "rotation:stop": empty,

  "discord:refresh": empty,
  "discord:probe": empty,
  "discord:connect": empty,
  "discord:disconnect": empty,
  "discord:publish": z.object({ presetId: idSchema }).strict(),
  "discord:clear": empty,

  "diagnostics:run": empty,
  "diagnostics:export": z.object({ format: z.enum(["json", "txt"]) }).strict(),

  "data:openFolder": empty,
  "data:deleteAll": empty,
  "app:openExternal": z.object({ target: externalLinkIdSchema }).strict(),

  "window:minimize": empty,
  "window:toggleMaximize": empty,
  "window:close": empty
} as const;

export type IpcChannel = keyof typeof IPC;
export type IpcInput<C extends IpcChannel> = z.input<(typeof IPC)[C]>;

/** Return type of each channel. */
export interface IpcOutputs {
  "state:get": AppSnapshot;
  "settings:update": Settings;
  "settings:export": FileOpResult;
  "settings:import": FileOpResult;
  "settings:reset": Settings;
  "catalog:add": CatalogEntry;
  "catalog:update": CatalogEntry;
  "catalog:remove": void;
  "catalog:clearHistory": void;
  "profile:create": ProfilesFile;
  "profile:rename": ProfilesFile;
  "profile:duplicate": ProfilesFile;
  "profile:switch": ProfilesFile;
  "profile:update": ProfilesFile;
  "profile:entryPrefs": ProfilesFile;
  "profile:resetEntry": ProfilesFile;
  "profile:reset": ProfilesFile;
  "profile:delete": ProfilesFile;
  "profile:export": FileOpResult;
  "profile:import": FileOpResult;
  "presets:create": Preset;
  "presets:save": Preset;
  "presets:duplicate": Preset;
  "presets:delete": void;
  "presets:export": FileOpResult;
  "presets:import": FileOpResult;
  "presets:updateLists": PresetsFile["lists"];
  "assets:import": { assetId: string } | null;
  "simulation:start": SimulationStatus;
  "simulation:stop": SimulationStatus;
  "rotation:start": RotationStatus;
  "rotation:stop": RotationStatus;
  "discord:refresh": DiscordStatus;
  "discord:probe": DiscordStatus;
  "discord:connect": DiscordStatus;
  "discord:disconnect": DiscordStatus;
  "discord:publish": DiscordStatus;
  "discord:clear": DiscordStatus;
  "diagnostics:run": DiagnosticResult[];
  "diagnostics:export": FileOpResult;
  "data:openFolder": void;
  "data:deleteAll": FileOpResult;
  "app:openExternal": void;
  "window:minimize": void;
  "window:toggleMaximize": void;
  "window:close": void;
}

export { STATE_CHANGED_EVENT } from "./constants";

/** The API the preload script exposes as `window.dam`. */
export interface DamApi {
  invoke<C extends IpcChannel>(
    channel: C,
    ...input: IpcInput<C> extends undefined ? [] : [IpcInput<C>]
  ): Promise<IpcOutputs[C]>;
  onStateChanged(cb: (snapshot: AppSnapshot) => void): () => void;
}
