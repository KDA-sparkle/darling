import {
  CATALOG_VERSION,
  CONFIG_VERSION,
  PRESETS_VERSION,
  PROFILES_VERSION,
  settingsSchema,
  type CatalogFile,
  type ConfigFile,
  type Profile,
  type ProfilesFile,
  type PresetsFile
} from "./schemas";
import { DEFAULT_LISTS } from "./templates";

export const defaultSettings = () => settingsSchema.parse({});

export const defaultConfig = (): ConfigFile => ({ schemaVersion: CONFIG_VERSION, settings: defaultSettings() });

export const defaultCatalog = (): CatalogFile => ({ schemaVersion: CATALOG_VERSION, entries: [], history: [] });

export const defaultPresetsFile = (): PresetsFile => ({
  schemaVersion: PRESETS_VERSION,
  presets: [],
  lists: structuredClone(DEFAULT_LISTS)
});

type BuiltIn = NonNullable<Profile["builtIn"]>;

export const BUILT_IN_PROFILE_IDS: Record<BuiltIn, string> = {
  gaming: "builtin-gaming",
  private: "builtin-private",
  streaming: "builtin-streaming"
};

export function builtInProfile(kind: BuiltIn, now: number): Profile {
  const base: Profile = {
    id: BUILT_IN_PROFILE_IDS[kind],
    name: kind === "gaming" ? "Gaming" : kind === "private" ? "Private" : "Streaming",
    builtIn: kind,
    favorites: [],
    hidden: [],
    labels: {},
    categories: [],
    entryCategory: {},
    dashboard: { showFavorites: true, showRecentHistory: true, showDiagnosticsSummary: true, showStudioShortcut: true },
    notificationPrefs: { onPublishFailure: true, onDiscordDisconnect: false },
    updatedAt: now
  };
  if (kind === "gaming") base.categories = ["Competitive", "Casual", "Co-op"];
  if (kind === "private") {
    base.dashboard = { ...base.dashboard, showRecentHistory: false };
    base.notificationPrefs = { onPublishFailure: false, onDiscordDisconnect: false };
  }
  if (kind === "streaming") {
    base.categories = ["Stream", "Off-stream"];
    base.notificationPrefs = { onPublishFailure: true, onDiscordDisconnect: true };
  }
  return base;
}

export const defaultProfilesFile = (now: number): ProfilesFile => ({
  schemaVersion: PROFILES_VERSION,
  activeProfileId: BUILT_IN_PROFILE_IDS.gaming,
  profiles: [builtInProfile("gaming", now), builtInProfile("private", now), builtInProfile("streaming", now)]
});
