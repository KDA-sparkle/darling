import { z } from "zod";
import { LANGUAGES } from "./i18n";

/* ------------------------------------------------------------------ */
/* Primitives                                                          */
/* ------------------------------------------------------------------ */

export const idSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/, "Invalid identifier");
/** Discord snowflake (application ID). Public value, not a secret. */
export const snowflakeSchema = z.string().regex(/^\d{17,20}$/, "An application ID is a 17–20 digit number");
export const timestampSchema = z.number().int().nonnegative();
const shortText = (max: number) => z.string().trim().max(max);

export const httpsUrlSchema = z
  .string()
  .trim()
  .max(512)
  .refine(v => {
    try {
      const u = new URL(v);
      return u.protocol === "https:" && !!u.hostname && !u.username && !u.password;
    } catch {
      return false;
    }
  }, "Must be a public https:// URL without credentials");

/** Activity types SET_ACTIVITY accepts per Discord's RPC documentation. Streaming (1) is not allowed. */
export const PUBLISHABLE_ACTIVITY_TYPES = [0, 2, 3, 5] as const;
export const publishableTypeSchema = z.union([z.literal(0), z.literal(2), z.literal(3), z.literal(5)]);
export type PublishableActivityType = z.infer<typeof publishableTypeSchema>;

/** Activity kinds used in the local catalogue (includes Streaming because users can catalogue it locally). */
export const activityKindSchema = z.enum(["playing", "streaming", "listening", "watching", "competing", "other"]);
export type ActivityKind = z.infer<typeof activityKindSchema>;

/* ------------------------------------------------------------------ */
/* Settings (config.json)                                              */
/* ------------------------------------------------------------------ */

export const themeSchema = z.enum(["dark", "oled", "yandere"]);
export const accentSchema = z.enum(["violet", "purple", "indigo", "fuchsia", "sakura", "crimson", "blood"]);

export const settingsSchema = z.object({
  theme: themeSchema.default("dark"),
  accent: accentSchema.default("violet"),
  language: z.enum(LANGUAGES).default("en"),
  startMinimized: z.boolean().default(false),
  startWithWindows: z.boolean().default(false),
  minimizeToTray: z.boolean().default(false),
  notifications: z.boolean().default(false),
  historyEnabled: z.boolean().default(true),
  historyLimit: z.number().int().min(10).max(5000).default(500),
  /** Lets the renderer display images from https URLs the user typed into presets. Off by default (no network). */
  remoteImagePreviews: z.boolean().default(false),
  discordClientId: snowflakeSchema.nullable().default(null),
  discordAutoConnect: z.boolean().default(false),
  /** how many times the app has been started; shown by the yandere theme */
  launchCount: z.number().int().min(0).default(0)
});
export type Settings = z.infer<typeof settingsSchema>;
export const settingsPatchSchema = settingsSchema.partial().strict();
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

export const CONFIG_VERSION = 1;
export const configFileSchema = z.object({
  schemaVersion: z.literal(CONFIG_VERSION),
  settings: settingsSchema
});
export type ConfigFile = z.infer<typeof configFileSchema>;

/* ------------------------------------------------------------------ */
/* Catalogue (catalog.json)                                            */
/* ------------------------------------------------------------------ */

/** manual = typed in by the user. studio = published by this app's Activity Studio and accepted by Discord. */
export const entrySourceSchema = z.enum(["manual", "studio"]);
export type EntrySource = z.infer<typeof entrySourceSchema>;

export const catalogEntrySchema = z.object({
  id: idSchema,
  name: shortText(100).min(1, "Name is required"),
  applicationId: snowflakeSchema.nullable().default(null),
  kind: activityKindSchema.default("playing"),
  source: entrySourceSchema,
  notes: shortText(500).default(""),
  createdAt: timestampSchema,
  /** For studio entries: when Discord last confirmed a publication. For manual entries: null. */
  lastObservedAt: timestampSchema.nullable().default(null)
});
export type CatalogEntry = z.infer<typeof catalogEntrySchema>;

export const newEntryInputSchema = z
  .object({
    name: shortText(100).min(1, "Name is required"),
    applicationId: snowflakeSchema.nullable().optional(),
    kind: activityKindSchema.optional(),
    notes: shortText(500).optional()
  })
  .strict();
export const entryPatchSchema = newEntryInputSchema.partial().strict();

export const historyKindSchema = z.enum([
  "published",
  "publish-failed",
  "cleared",
  "simulation-started",
  "simulation-stopped"
]);
export const historyRecordSchema = z.object({
  id: idSchema,
  at: timestampSchema,
  kind: historyKindSchema,
  name: shortText(100),
  presetId: idSchema.nullable(),
  detail: shortText(300).default("")
});
export type HistoryRecord = z.infer<typeof historyRecordSchema>;

export const CATALOG_VERSION = 1;
export const catalogFileSchema = z.object({
  schemaVersion: z.literal(CATALOG_VERSION),
  entries: z.array(catalogEntrySchema).max(5000),
  history: z.array(historyRecordSchema).max(5000)
});
export type CatalogFile = z.infer<typeof catalogFileSchema>;

/* ------------------------------------------------------------------ */
/* Profiles (profiles.json)                                            */
/* ------------------------------------------------------------------ */

export const labelSchema = shortText(24).min(1);
export const categorySchema = shortText(32).min(1);

export const dashboardPrefsSchema = z.object({
  showFavorites: z.boolean().default(true),
  showRecentHistory: z.boolean().default(true),
  showDiagnosticsSummary: z.boolean().default(true),
  showStudioShortcut: z.boolean().default(true)
});
export const notificationPrefsSchema = z.object({
  onPublishFailure: z.boolean().default(true),
  onDiscordDisconnect: z.boolean().default(false)
});

export const profileSchema = z.object({
  id: idSchema,
  name: shortText(40).min(1, "Profile name is required"),
  builtIn: z.enum(["gaming", "private", "streaming"]).nullable().default(null),
  favorites: z.array(idSchema).max(5000).default([]),
  hidden: z.array(idSchema).max(5000).default([]),
  labels: z.record(idSchema, z.array(labelSchema).max(8)).default({}),
  categories: z.array(categorySchema).max(50).default([]),
  entryCategory: z.record(idSchema, categorySchema).default({}),
  dashboard: dashboardPrefsSchema.default({
    showFavorites: true,
    showRecentHistory: true,
    showDiagnosticsSummary: true,
    showStudioShortcut: true
  }),
  notificationPrefs: notificationPrefsSchema.default({ onPublishFailure: true, onDiscordDisconnect: false }),
  updatedAt: timestampSchema
});
export type Profile = z.infer<typeof profileSchema>;
export type DashboardPrefs = z.infer<typeof dashboardPrefsSchema>;
export type NotificationPrefs = z.infer<typeof notificationPrefsSchema>;

export const PROFILES_VERSION = 1;
export const profilesFileSchema = z
  .object({
    schemaVersion: z.literal(PROFILES_VERSION),
    activeProfileId: idSchema,
    profiles: z.array(profileSchema).min(1).max(100)
  })
  .refine(f => f.profiles.some(p => p.id === f.activeProfileId), "Active profile does not exist")
  .refine(f => new Set(f.profiles.map(p => p.id)).size === f.profiles.length, "Duplicate profile IDs");
export type ProfilesFile = z.infer<typeof profilesFileSchema>;

/** Portable single-profile export. */
export const profileExportSchema = z.object({
  format: z.literal("dam-profile"),
  version: z.literal(1),
  profile: profileSchema.omit({ id: true, builtIn: true, updatedAt: true }),
  /** catalogue entries the profile references, so preferences can be re-attached on another machine */
  entries: z
    .array(catalogEntrySchema.pick({ id: true, name: true, applicationId: true, kind: true, notes: true }))
    .max(5000)
    .default([])
});
export type ProfileExport = z.infer<typeof profileExportSchema>;

/* ------------------------------------------------------------------ */
/* Activity Studio presets (presets.json)                              */
/* ------------------------------------------------------------------ */

export const templateIdSchema = z.enum([
  "valorant",
  "game",
  "music",
  "streaming",
  "video",
  "application",
  "generic",
  "custom"
]);
export type TemplateId = z.infer<typeof templateIdSchema>;

export const imageSlotSchema = z.enum([
  "large",
  "small",
  "background",
  "rankIcon",
  "agentPortrait",
  "mapArt",
  "artwork",
  "thumbnail"
]);
export type ImageSlot = z.infer<typeof imageSlotSchema>;

/** File name of an image copied into the app's asset store: sha256 + extension. */
export const assetIdSchema = z.string().regex(/^[a-f0-9]{64}\.(png|jpg|webp|gif)$/, "Invalid asset id");

export const imageRefSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  /** Local file in the app's asset store. Preview only: cannot be published. */
  z.object({ kind: z.literal("local"), assetId: assetIdSchema }),
  /** Rich Presence asset key uploaded in the Developer Portal (Discord lowercases keys). */
  z.object({
    kind: z.literal("asset-key"),
    key: z.string().regex(/^[a-z0-9_.-]{1,64}$/, "Asset keys are lowercase letters, digits, - _ .")
  }),
  z.object({ kind: z.literal("url"), url: httpsUrlSchema })
]);
export type ImageRef = z.infer<typeof imageRefSchema>;

export const fieldValueSchema = z.union([z.string().max(500), z.number().finite(), z.boolean()]);
export type FieldValue = z.infer<typeof fieldValueSchema>;

export const customFieldSchema = z.object({
  key: z
    .string()
    .regex(/^[a-zA-Z][a-zA-Z0-9]{0,23}$/, "Field keys start with a letter and contain only letters and digits"),
  label: shortText(40).min(1),
  kind: z.enum(["text", "number", "toggle"]),
  optional: z.boolean().default(true)
});
export type CustomField = z.infer<typeof customFieldSchema>;

export const buttonSchema = z.object({
  label: z.string().trim().min(1).max(32),
  url: httpsUrlSchema
});

export const presetSchema = z.object({
  id: idSchema,
  name: shortText(60).min(1, "Preset name is required"),
  template: templateIdSchema,
  fields: z.record(z.string().max(32), fieldValueSchema).default({}),
  customFields: z.array(customFieldSchema).max(20).default([]),
  text: z.object({
    details: z.string().max(256).default(""),
    state: z.string().max(256).default(""),
    largeText: z.string().max(256).default(""),
    smallText: z.string().max(256).default("")
  }),
  images: z.partialRecord(imageSlotSchema, imageRefSchema).default({}),
  largeImageSlot: imageSlotSchema.nullable().default(null),
  smallImageSlot: imageSlotSchema.nullable().default(null),
  timer: z.object({
    mode: z.enum(["none", "elapsed", "remaining"]).default("none"),
    /** seconds already elapsed when the activity starts */
    offsetSec: z.number().int().min(0).max(359999).default(0),
    /** total length in seconds, used by "remaining" */
    durationSec: z.number().int().min(0).max(359999).default(0)
  }),
  style: z.object({
    accent: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .default("#8b5cf6"),
    layout: z.enum(["compact", "detailed", "banner"]).default("detailed")
  }),
  publish: z.object({
    activityType: publishableTypeSchema.default(0),
    statusDisplayType: z
      .union([z.literal(0), z.literal(1), z.literal(2)])
      .nullable()
      .default(null),
    buttons: z.array(buttonSchema).max(2).default([])
  }),
  createdAt: timestampSchema,
  updatedAt: timestampSchema
});
export type Preset = z.infer<typeof presetSchema>;

export const studioListsSchema = z.object({
  valorantMaps: z.array(shortText(32).min(1)).min(1).max(100),
  valorantAgents: z.array(shortText(32).min(1)).min(1).max(100),
  valorantModes: z.array(shortText(32).min(1)).min(1).max(100)
});
export type StudioLists = z.infer<typeof studioListsSchema>;

export const PRESETS_VERSION = 1;
export const presetsFileSchema = z.object({
  schemaVersion: z.literal(PRESETS_VERSION),
  presets: z.array(presetSchema).max(500),
  lists: studioListsSchema
});
export type PresetsFile = z.infer<typeof presetsFileSchema>;

/** Portable preset export. Local images are stripped because the files aren't included. */
export const presetExportSchema = z.object({
  format: z.literal("dam-presets"),
  version: z.literal(1),
  presets: z
    .array(presetSchema.omit({ id: true, createdAt: true, updatedAt: true }))
    .min(1)
    .max(500)
});
export type PresetExport = z.infer<typeof presetExportSchema>;

/** Full settings backup (settings only; never contains secrets — the app stores none). */
export const settingsExportSchema = z.object({
  format: z.literal("dam-settings"),
  version: z.literal(1),
  settings: settingsSchema
});
