import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";

import {
  builtInProfile,
  BUILT_IN_PROFILE_IDS,
  defaultCatalog,
  defaultConfig,
  defaultPresetsFile,
  defaultProfilesFile,
  defaultSettings
} from "@activity-shared/defaults";
import {
  CATALOG_VERSION,
  CONFIG_VERSION,
  catalogFileSchema,
  configFileSchema,
  PRESETS_VERSION,
  presetExportSchema,
  presetsFileSchema,
  profileExportSchema,
  PROFILES_VERSION,
  profilesFileSchema,
  settingsExportSchema,
  type CatalogEntry,
  type CatalogFile,
  type ConfigFile,
  type DashboardPrefs,
  type HistoryRecord,
  type NotificationPrefs,
  type Preset,
  type PresetExport,
  type PresetsFile,
  type Profile,
  type ProfileExport,
  type ProfilesFile,
  type Settings,
  type SettingsPatch,
  type StudioLists,
  type TemplateId
} from "@activity-shared/schemas";
import type { DiagnosticEvent, SimulationStatus, StorageHealth } from "@activity-shared/status";
import { createPreset } from "@activity-shared/templates";

import { en, LocalizedError, makeT, type T, type Vars } from "@activity-shared/i18n";

import { JsonStore } from "./jsonStore";
import { catalogMigrations, configMigrations, presetsMigrations, profilesMigrations } from "./migrations";
import { N_ } from "@activity-shared/i18n";

/** A user-facing error; translated with the UI language at the IPC boundary. */
export class UserError extends LocalizedError {}

const MAX_EVENTS = 200;

/**
 * Owns all locally persisted data. Every mutation validates, persists atomically and emits "changed".
 * Nothing here talks to Discord.
 */
export class AppState extends EventEmitter<{ changed: []; settings: [Settings, Settings] }> {
  private readonly configStore: JsonStore<ConfigFile>;
  private readonly catalogStore: JsonStore<CatalogFile>;
  private readonly profilesStore: JsonStore<ProfilesFile>;
  private readonly presetsStore: JsonStore<PresetsFile>;

  config!: ConfigFile;
  catalog!: CatalogFile;
  profiles!: ProfilesFile;
  presets!: PresetsFile;
  simulation: SimulationStatus = { presetId: null, startedAt: null };
  readonly storage = new Map<string, StorageHealth>();
  readonly events: DiagnosticEvent[] = [];

  constructor(
    readonly dataDir: string,
    private readonly now: () => number = Date.now
  ) {
    super();
    const onHealth = (h: StorageHealth) => {
      this.storage.set(h.file, h);
      if (h.state === "recovered" || h.state === "write-error")
        this.log(h.state === "recovered" ? "warning" : "error", `storage · ${h.file}`, h.key, h.vars);
      else if (h.state === "migrated") this.log("info", `storage · ${h.file}`, h.key, h.vars);
    };
    this.configStore = new JsonStore({
      dir: dataDir,
      file: "config.json",
      schema: configFileSchema,
      defaults: defaultConfig,
      currentVersion: CONFIG_VERSION,
      migrations: configMigrations,
      onHealth
    });
    this.catalogStore = new JsonStore({
      dir: dataDir,
      file: "catalog.json",
      schema: catalogFileSchema,
      defaults: defaultCatalog,
      currentVersion: CATALOG_VERSION,
      migrations: catalogMigrations,
      onHealth
    });
    this.profilesStore = new JsonStore({
      dir: dataDir,
      file: "profiles.json",
      schema: profilesFileSchema,
      defaults: () => defaultProfilesFile(this.now()),
      currentVersion: PROFILES_VERSION,
      migrations: profilesMigrations,
      onHealth
    });
    this.presetsStore = new JsonStore({
      dir: dataDir,
      file: "presets.json",
      schema: presetsFileSchema,
      defaults: defaultPresetsFile,
      currentVersion: PRESETS_VERSION,
      migrations: presetsMigrations,
      onHealth
    });
  }

  load() {
    this.config = this.configStore.load();
    this.catalog = this.catalogStore.load();
    this.profiles = this.profilesStore.load();
    this.presets = this.presetsStore.load();
    this.ensureBuiltInProfiles();
  }

  flush() {
    return Promise.all([
      this.configStore.flush(),
      this.catalogStore.flush(),
      this.profilesStore.flush(),
      this.presetsStore.flush()
    ]);
  }

  /** `key` is an English message with {placeholders}; it's translated when shown. */
  log(level: DiagnosticEvent["level"], source: string, key: string, vars?: Vars) {
    this.events.unshift({ at: this.now(), level, source, message: en(key, vars), key, vars });
    if (this.events.length > MAX_EVENTS) this.events.length = MAX_EVENTS;
    this.emit("changed");
  }

  private changed() {
    this.emit("changed");
  }

  /** Translator for the current UI language. */
  get t(): T {
    return makeT(this.config?.settings.language ?? "en");
  }

  get settings() {
    return this.config.settings;
  }

  get activeProfile(): Profile {
    return this.profiles.profiles.find(p => p.id === this.profiles.activeProfileId) ?? this.profiles.profiles[0]!;
  }

  /* -------------------------------- settings -------------------------------- */

  async updateSettings(patch: SettingsPatch): Promise<Settings> {
    const prev = this.config.settings;
    const next = configFileSchema.parse({ ...this.config, settings: { ...prev, ...patch } });
    await this.configStore.save(next);
    this.config = next;
    // turning history off keeps existing records until the user clears them
    this.trimHistory();
    this.emit("settings", next.settings, prev);
    this.changed();
    return next.settings;
  }

  resetSettings() {
    // the language is kept: resetting shouldn't switch the UI to a language the user may not read
    return this.updateSettings({ ...defaultSettings(), language: this.settings.language });
  }

  exportSettings() {
    return settingsExportSchema.parse({ format: "dam-settings", version: 1, settings: this.config.settings });
  }

  async importSettings(raw: unknown): Promise<Settings> {
    const parsed = settingsExportSchema.safeParse(raw);
    if (!parsed.success) throw new UserError("Not a valid settings file: {issue}", { issue: firstIssue(parsed.error) });
    return this.updateSettings(parsed.data.settings);
  }

  /* -------------------------------- catalogue -------------------------------- */

  private async saveCatalog(next: CatalogFile) {
    const valid = catalogFileSchema.parse(next);
    await this.catalogStore.save(valid);
    this.catalog = valid;
    this.changed();
  }

  async addEntry(input: {
    name: string;
    applicationId?: string | null;
    kind?: CatalogEntry["kind"];
    notes?: string;
  }): Promise<CatalogEntry> {
    if (input.applicationId && this.catalog.entries.some(e => e.applicationId === input.applicationId))
      throw new UserError("An entry with this application ID already exists");
    const entry: CatalogEntry = {
      id: randomUUID(),
      name: input.name.trim(),
      applicationId: input.applicationId ?? null,
      kind: input.kind ?? "playing",
      source: "manual",
      notes: input.notes ?? "",
      createdAt: this.now(),
      lastObservedAt: null
    };
    await this.saveCatalog({ ...this.catalog, entries: [...this.catalog.entries, entry] });
    return entry;
  }

  async updateEntry(
    id: string,
    patch: Partial<Pick<CatalogEntry, "name" | "applicationId" | "kind" | "notes">>
  ): Promise<CatalogEntry> {
    const current = this.catalog.entries.find(e => e.id === id);
    if (!current) throw new UserError("Entry not found");
    if (patch.applicationId && this.catalog.entries.some(e => e.id !== id && e.applicationId === patch.applicationId))
      throw new UserError("Another entry already uses this application ID");
    const updated = { ...current, ...patch };
    await this.saveCatalog({ ...this.catalog, entries: this.catalog.entries.map(e => (e.id === id ? updated : e)) });
    return updated;
  }

  async removeEntry(id: string) {
    if (!this.catalog.entries.some(e => e.id === id)) throw new UserError("Entry not found");
    await this.saveCatalog({ ...this.catalog, entries: this.catalog.entries.filter(e => e.id !== id) });
    await this.saveProfiles({ ...this.profiles, profiles: this.profiles.profiles.map(p => stripEntry(p, id)) });
  }

  /** Records a publication that Discord acknowledged, as a catalogue entry with source "studio". */
  async recordStudioObservation(preset: Preset, at: number) {
    const id = `studio-${preset.id}`;
    const existing = this.catalog.entries.find(e => e.id === id);
    const kind =
      (["playing", "other", "listening", "watching", "other", "competing"] as const)[preset.publish.activityType] ??
      "playing";
    const entry: CatalogEntry = existing
      ? { ...existing, name: preset.name, kind, lastObservedAt: at }
      : {
          id,
          name: preset.name,
          applicationId: null,
          kind,
          source: "studio",
          notes: "",
          createdAt: at,
          lastObservedAt: at
        };
    await this.saveCatalog({
      ...this.catalog,
      entries: existing ? this.catalog.entries.map(e => (e.id === id ? entry : e)) : [...this.catalog.entries, entry]
    });
  }

  async addHistory(record: Omit<HistoryRecord, "id" | "at">) {
    if (!this.settings.historyEnabled) return;
    const rec: HistoryRecord = { ...record, id: randomUUID(), at: this.now() };
    const history = [rec, ...this.catalog.history].slice(0, this.settings.historyLimit);
    await this.saveCatalog({ ...this.catalog, history });
  }

  private trimHistory() {
    if (this.catalog.history.length > this.settings.historyLimit)
      void this.saveCatalog({ ...this.catalog, history: this.catalog.history.slice(0, this.settings.historyLimit) });
  }

  clearHistory() {
    return this.saveCatalog({ ...this.catalog, history: [] });
  }

  /* -------------------------------- profiles -------------------------------- */

  private async saveProfiles(next: ProfilesFile) {
    const valid = profilesFileSchema.parse(next);
    await this.profilesStore.save(valid);
    this.profiles = valid;
    this.changed();
    return valid;
  }

  private ensureBuiltInProfiles() {
    const missing = (Object.keys(BUILT_IN_PROFILE_IDS) as (keyof typeof BUILT_IN_PROFILE_IDS)[]).filter(
      k => !this.profiles.profiles.some(p => p.builtIn === k)
    );
    if (missing.length)
      void this.saveProfiles({
        ...this.profiles,
        profiles: [...this.profiles.profiles, ...missing.map(k => builtInProfile(k, this.now()))]
      });
  }

  private profile(id: string) {
    const p = this.profiles.profiles.find(x => x.id === id);
    if (!p) throw new UserError("Profile not found");
    return p;
  }

  private replaceProfile(updated: Profile) {
    return this.saveProfiles({
      ...this.profiles,
      profiles: this.profiles.profiles.map(p => (p.id === updated.id ? { ...updated, updatedAt: this.now() } : p))
    });
  }

  private uniqueName(name: string, exceptId?: string) {
    if (this.profiles.profiles.some(p => p.id !== exceptId && p.name.toLowerCase() === name.trim().toLowerCase()))
      throw new UserError('A profile named "{name}" already exists', { name: name.trim() });
    return name.trim();
  }

  async createProfile(name: string) {
    const base = builtInProfile("gaming", this.now());
    const profile: Profile = { ...base, id: randomUUID(), name: this.uniqueName(name), builtIn: null, categories: [] };
    return this.saveProfiles({ ...this.profiles, profiles: [...this.profiles.profiles, profile] });
  }

  async renameProfile(id: string, name: string) {
    return this.replaceProfile({ ...this.profile(id), name: this.uniqueName(name, id) });
  }

  async duplicateProfile(id: string) {
    const src = this.profile(id);
    let name = this.t("{name} copy", { name: src.name });
    for (let i = 2; this.profiles.profiles.some(p => p.name.toLowerCase() === name.toLowerCase()); i++)
      name = this.t("{name} copy {n}", { name: src.name, n: i });
    const copy: Profile = {
      ...structuredClone(src),
      id: randomUUID(),
      name: name.slice(0, 40),
      builtIn: null,
      updatedAt: this.now()
    };
    return this.saveProfiles({ ...this.profiles, profiles: [...this.profiles.profiles, copy] });
  }

  async switchProfile(id: string) {
    this.profile(id);
    return this.saveProfiles({ ...this.profiles, activeProfileId: id });
  }

  async updateProfile(
    id: string,
    patch: {
      dashboard?: Partial<DashboardPrefs>;
      notificationPrefs?: Partial<NotificationPrefs>;
      categories?: string[];
    }
  ) {
    const p = this.profile(id);
    const next: Profile = {
      ...p,
      dashboard: { ...p.dashboard, ...patch.dashboard },
      notificationPrefs: { ...p.notificationPrefs, ...patch.notificationPrefs }
    };
    if (patch.categories) {
      const cats = [...new Set(patch.categories.map(c => c.trim()).filter(Boolean))];
      next.categories = cats;
      next.entryCategory = Object.fromEntries(Object.entries(p.entryCategory).filter(([, c]) => cats.includes(c)));
    }
    return this.replaceProfile(next);
  }

  /** Local-only per-entry preferences on the active profile. */
  async setEntryPrefs(
    entryId: string,
    prefs: { favorite?: boolean; hidden?: boolean; labels?: string[]; category?: string | null }
  ) {
    if (!this.catalog.entries.some(e => e.id === entryId)) throw new UserError("Entry not found");
    const p = structuredClone(this.activeProfile);
    const toggle = (list: string[], on: boolean | undefined) =>
      on === undefined ? list : on ? [...new Set([...list, entryId])] : list.filter(x => x !== entryId);
    p.favorites = toggle(p.favorites, prefs.favorite);
    p.hidden = toggle(p.hidden, prefs.hidden);
    if (prefs.labels) {
      const labels = [...new Set(prefs.labels.map(l => l.trim()).filter(Boolean))];
      if (labels.length) p.labels[entryId] = labels;
      else delete p.labels[entryId];
    }
    if (prefs.category !== undefined) {
      if (prefs.category === null) delete p.entryCategory[entryId];
      else {
        if (!p.categories.includes(prefs.category)) p.categories.push(prefs.category);
        p.entryCategory[entryId] = prefs.category;
      }
    }
    return this.replaceProfile(p);
  }

  async resetEntryPrefs(entryId: string) {
    return this.replaceProfile(stripEntry(this.activeProfile, entryId));
  }

  async resetProfile(id: string) {
    const p = this.profile(id);
    const fresh = p.builtIn
      ? builtInProfile(p.builtIn, this.now())
      : { ...builtInProfile("gaming", this.now()), categories: [] };
    return this.replaceProfile({ ...fresh, id: p.id, name: p.name, builtIn: p.builtIn });
  }

  async deleteProfile(id: string) {
    const p = this.profile(id);
    if (p.builtIn) throw new UserError("Built-in profiles can be reset but not deleted");
    const profiles = this.profiles.profiles.filter(x => x.id !== id);
    const activeProfileId =
      this.profiles.activeProfileId === id ? BUILT_IN_PROFILE_IDS.gaming : this.profiles.activeProfileId;
    return this.saveProfiles({ ...this.profiles, profiles, activeProfileId });
  }

  exportProfile(id: string): ProfileExport {
    const p = this.profile(id);
    const referenced = new Set([
      ...p.favorites,
      ...p.hidden,
      ...Object.keys(p.labels),
      ...Object.keys(p.entryCategory)
    ]);
    const entries = this.catalog.entries
      .filter(e => referenced.has(e.id))
      .map(({ id: eid, name, applicationId, kind, notes }) => ({ id: eid, name, applicationId, kind, notes }));
    const { id: _id, builtIn: _b, updatedAt: _u, ...rest } = p;
    return profileExportSchema.parse({ format: "dam-profile", version: 1, profile: rest, entries });
  }

  /** Imports a profile as a new custom profile. Referenced entries are matched by application ID or name, or created. */
  async importProfile(raw: unknown): Promise<Profile> {
    const parsed = profileExportSchema.safeParse(raw);
    if (!parsed.success) throw new UserError("Not a valid profile file: {issue}", { issue: firstIssue(parsed.error) });
    const { profile, entries } = parsed.data;

    const idMap = new Map<string, string>();
    const created: CatalogEntry[] = [];
    for (const e of entries) {
      const match = this.catalog.entries.find(
        x => (e.applicationId && x.applicationId === e.applicationId) || x.name.toLowerCase() === e.name.toLowerCase()
      );
      if (match) idMap.set(e.id, match.id);
      else {
        const ne: CatalogEntry = {
          ...e,
          id: randomUUID(),
          source: "manual",
          createdAt: this.now(),
          lastObservedAt: null
        };
        created.push(ne);
        idMap.set(e.id, ne.id);
      }
    }
    const remap = (ids: string[]) => ids.map(i => idMap.get(i)).filter((x): x is string => !!x);
    const remapRecord = <V>(r: Record<string, V>) =>
      Object.fromEntries(Object.entries(r).flatMap(([k, v]) => (idMap.has(k) ? [[idMap.get(k)!, v]] : [])));

    let name = profile.name;
    for (let i = 2; this.profiles.profiles.some(p => p.name.toLowerCase() === name.toLowerCase()); i++)
      name = `${profile.name} (${i})`;

    const imported: Profile = {
      ...profile,
      id: randomUUID(),
      name: name.slice(0, 40),
      builtIn: null,
      favorites: remap(profile.favorites),
      hidden: remap(profile.hidden),
      labels: remapRecord(profile.labels),
      entryCategory: remapRecord(profile.entryCategory),
      updatedAt: this.now()
    };
    if (created.length) await this.saveCatalog({ ...this.catalog, entries: [...this.catalog.entries, ...created] });
    await this.saveProfiles({ ...this.profiles, profiles: [...this.profiles.profiles, imported] });
    return imported;
  }

  /* -------------------------------- presets -------------------------------- */

  private async savePresets(next: PresetsFile) {
    const valid = presetsFileSchema.parse(next);
    await this.presetsStore.save(valid);
    this.presets = valid;
    this.changed();
  }

  preset(id: string) {
    const p = this.presets.presets.find(x => x.id === id);
    if (!p) throw new UserError("Preset not found");
    return p;
  }

  async createPreset(template: TemplateId, name?: string) {
    const preset = createPreset(template, randomUUID(), this.now(), name, this.t);
    await this.savePresets({ ...this.presets, presets: [...this.presets.presets, preset] });
    return preset;
  }

  async savePreset(input: Preset) {
    const exists = this.presets.presets.some(p => p.id === input.id);
    const preset = { ...input, updatedAt: this.now() };
    await this.savePresets({
      ...this.presets,
      presets: exists
        ? this.presets.presets.map(p => (p.id === preset.id ? preset : p))
        : [...this.presets.presets, preset]
    });
    return preset;
  }

  async duplicatePreset(id: string) {
    const src = this.preset(id);
    const copy: Preset = {
      ...structuredClone(src),
      id: randomUUID(),
      name: this.t("{name} copy", { name: src.name }).slice(0, 60),
      createdAt: this.now(),
      updatedAt: this.now()
    };
    await this.savePresets({ ...this.presets, presets: [...this.presets.presets, copy] });
    return copy;
  }

  async deletePreset(id: string) {
    this.preset(id);
    if (this.simulation.presetId === id) this.stopSimulation();
    await this.savePresets({ ...this.presets, presets: this.presets.presets.filter(p => p.id !== id) });
  }

  async updateLists(lists: StudioLists) {
    const clean = (l: string[]) => [...new Set(l.map(x => x.trim()).filter(Boolean))];
    return this.savePresets({
      ...this.presets,
      lists: {
        valorantMaps: clean(lists.valorantMaps),
        valorantAgents: clean(lists.valorantAgents),
        valorantModes: clean(lists.valorantModes)
      }
    });
  }

  /** Local image references are replaced with "none": the image files aren't part of the export. */
  exportPresets(ids: string[]): { data: PresetExport; strippedImages: number } {
    let strippedImages = 0;
    const presets = ids.map(id => {
      const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = structuredClone(this.preset(id));
      for (const slot of Object.keys(rest.images) as (keyof typeof rest.images)[]) {
        if (rest.images[slot]?.kind === "local") {
          rest.images[slot] = { kind: "none" };
          strippedImages++;
        }
      }
      return rest;
    });
    return { data: presetExportSchema.parse({ format: "dam-presets", version: 1, presets }), strippedImages };
  }

  async importPresets(raw: unknown, assetExists: (id: string) => boolean): Promise<number> {
    const parsed = presetExportSchema.safeParse(raw);
    if (!parsed.success) throw new UserError("Not a valid preset file: {issue}", { issue: firstIssue(parsed.error) });
    if (this.presets.presets.length + parsed.data.presets.length > 500)
      throw new UserError("Importing would exceed the 500 preset limit");
    const now = this.now();
    const presets: Preset[] = parsed.data.presets.map(p => {
      const images = { ...p.images };
      for (const slot of Object.keys(images) as (keyof typeof images)[]) {
        const ref = images[slot];
        if (ref?.kind === "local" && !assetExists(ref.assetId)) images[slot] = { kind: "none" };
      }
      return { ...p, images, id: randomUUID(), createdAt: now, updatedAt: now };
    });
    await this.savePresets({ ...this.presets, presets: [...this.presets.presets, ...presets] });
    return presets.length;
  }

  referencedAssets(): Set<string> {
    const ids = new Set<string>();
    for (const p of this.presets.presets)
      for (const ref of Object.values(p.images)) if (ref?.kind === "local") ids.add(ref.assetId);
    return ids;
  }

  /* -------------------------------- simulation (mode A) -------------------------------- */

  startSimulation(presetId: string): SimulationStatus {
    const preset = this.preset(presetId);
    this.simulation = { presetId, startedAt: this.now() };
    void this.addHistory({
      kind: "simulation-started",
      name: preset.name,
      presetId,
      detail: N_("Local simulation only. Nothing was sent to Discord.")
    });
    this.changed();
    return this.simulation;
  }

  stopSimulation(): SimulationStatus {
    const id = this.simulation.presetId;
    if (id) {
      const name = this.presets.presets.find(p => p.id === id)?.name ?? "Preset";
      void this.addHistory({ kind: "simulation-stopped", name, presetId: id, detail: "" });
    }
    this.simulation = { presetId: null, startedAt: null };
    this.changed();
    return this.simulation;
  }

  /* -------------------------------- data -------------------------------- */

  /** Restores every file to defaults (used by "Delete all local data"). */
  async resetAll() {
    this.simulation = { presetId: null, startedAt: null };
    await this.configStore.save(defaultConfig());
    await this.catalogStore.save(defaultCatalog());
    await this.profilesStore.save(defaultProfilesFile(this.now()));
    await this.presetsStore.save(defaultPresetsFile());
    const prev = this.config.settings;
    this.load();
    this.emit("settings", this.config.settings, prev);
    this.changed();
  }
}

function stripEntry(p: Profile, entryId: string): Profile {
  const labels = { ...p.labels };
  const entryCategory = { ...p.entryCategory };
  delete labels[entryId];
  delete entryCategory[entryId];
  return {
    ...p,
    favorites: p.favorites.filter(x => x !== entryId),
    hidden: p.hidden.filter(x => x !== entryId),
    labels,
    entryCategory
  };
}

function firstIssue(err: { issues: { path: PropertyKey[]; message: string }[] }) {
  const i = err.issues[0];
  return i ? `${i.path.map(String).join(".") || "file"}: ${i.message}` : "unknown error";
}
