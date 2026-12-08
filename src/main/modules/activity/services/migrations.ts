import type { Migration } from "./jsonStore";

/**
 * Schema version 0 means "no schemaVersion field". These exist so files hand-edited or written by an
 * early build still load. Add a new entry (e.g. `1: v1 => v2`) whenever a file's schema changes.
 */

export const configMigrations: Record<number, Migration> = {
  // v0: settings either nested under "settings" or written flat at the top level
  0: raw => ({ settings: typeof raw.settings === "object" && raw.settings !== null ? raw.settings : { ...raw } })
};

export const catalogMigrations: Record<number, Migration> = {
  0: raw => ({
    entries: Array.isArray(raw.entries) ? raw.entries : [],
    history: Array.isArray(raw.history) ? raw.history : []
  })
};

export const profilesMigrations: Record<number, Migration> = {
  0: raw => ({ activeProfileId: raw.activeProfileId, profiles: raw.profiles })
};

export const presetsMigrations: Record<number, Migration> = {
  0: raw => ({ presets: Array.isArray(raw.presets) ? raw.presets : [], lists: raw.lists })
};
