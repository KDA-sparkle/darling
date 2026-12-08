import { en, type T } from "./i18n";
import type {
  FieldValue,
  ImageRef,
  ImageSlot,
  Preset,
  PublishableActivityType,
  StudioLists,
  TemplateId
} from "./schemas";

/* ------------------------------------------------------------------ */
/* Template definitions                                                */
/* ------------------------------------------------------------------ */

export type FieldKind = "text" | "textarea" | "number" | "select" | "toggle";
export type ListRef = keyof StudioLists;

export interface FieldDef {
  key: string;
  label: string;
  kind: FieldKind;
  group: string;
  required?: boolean;
  min?: number;
  max?: number;
  maxLength?: number;
  options?: readonly string[];
  /** options come from an editable list stored with the presets */
  list?: ListRef;
  help?: string;
  /** a made-up value with no real data source (viewer counts, etc.) */
  simulated?: boolean;
  /** only shown when this returns true */
  visible?(fields: Record<string, FieldValue>): boolean;
}

export interface TemplateDef {
  id: TemplateId;
  name: string;
  description: string;
  defaultActivityType: PublishableActivityType;
  fields: readonly FieldDef[];
  imageSlots: readonly ImageSlot[];
  defaultText: Preset["text"];
  defaultLargeSlot: ImageSlot | null;
  defaultSmallSlot: ImageSlot | null;
  defaultTimer: Preset["timer"];
  defaultFields: Record<string, FieldValue>;
  /** shown in the Studio next to the publish button */
  publishNotes: readonly string[];
}

export const VALORANT_RANKS = [
  "Iron",
  "Bronze",
  "Silver",
  "Gold",
  "Platinum",
  "Diamond",
  "Ascendant",
  "Immortal",
  "Radiant"
] as const;
export const VALORANT_MATCH_STATUSES = ["In menus", "In queue", "Agent select", "In match", "Post-game"] as const;

export const DEFAULT_LISTS: StudioLists = {
  valorantMaps: [
    "Abyss",
    "Ascent",
    "Bind",
    "Breeze",
    "Corrode",
    "Fracture",
    "Haven",
    "Icebox",
    "Lotus",
    "Pearl",
    "Split",
    "Sunset"
  ],
  valorantAgents: [
    "Astra",
    "Breach",
    "Brimstone",
    "Chamber",
    "Clove",
    "Cypher",
    "Deadlock",
    "Fade",
    "Gekko",
    "Harbor",
    "Iso",
    "Jett",
    "KAY/O",
    "Killjoy",
    "Neon",
    "Omen",
    "Phoenix",
    "Raze",
    "Reyna",
    "Sage",
    "Skye",
    "Sova",
    "Tejo",
    "Veto",
    "Viper",
    "Vyse",
    "Waylay",
    "Yoru"
  ],
  valorantModes: [
    "Competitive",
    "Unrated",
    "Swiftplay",
    "Spike Rush",
    "Deathmatch",
    "Team Deathmatch",
    "Escalation",
    "Premier",
    "Custom"
  ]
};

const APP_NAME_NOTE =
  'Discord shows the name of the application registered in your Developer Portal ("Playing <app name>"). The template name is not sent.';
const LOCAL_IMAGE_NOTE =
  "Images chosen from your computer are preview-only. To publish an image, use a Developer Portal asset key or a public https URL.";

const hasTier = (f: Record<string, FieldValue>) => f.rank !== "Radiant";

export const TEMPLATES: Record<TemplateId, TemplateDef> = {
  valorant: {
    id: "valorant",
    name: "Valorant",
    description: "A detailed competitive match card: rank, agent, map, mode and score.",
    defaultActivityType: 0,
    fields: [
      { key: "playerLabel", label: "Player name / label", kind: "text", group: "Player", maxLength: 32 },
      { key: "rank", label: "Rank", kind: "select", group: "Player", options: VALORANT_RANKS, required: true },
      {
        key: "tier",
        label: "Tier",
        kind: "number",
        group: "Player",
        min: 1,
        max: 3,
        required: true,
        visible: hasTier,
        help: "1–3. Radiant has no tier."
      },
      {
        key: "rankKind",
        label: "Rank shown",
        kind: "select",
        group: "Player",
        options: ["Current", "Peak"],
        required: true
      },
      {
        key: "level",
        label: "Account level",
        kind: "number",
        group: "Player",
        min: 1,
        max: 9999,
        help: "Custom value entered by you."
      },
      { key: "agent", label: "Agent", kind: "select", group: "Match", list: "valorantAgents", required: true },
      { key: "map", label: "Map", kind: "select", group: "Match", list: "valorantMaps", required: true },
      { key: "mode", label: "Game mode", kind: "select", group: "Match", list: "valorantModes", required: true },
      {
        key: "status",
        label: "Match status",
        kind: "select",
        group: "Match",
        options: VALORANT_MATCH_STATUSES,
        required: true
      },
      { key: "allyScore", label: "Your team score", kind: "number", group: "Match", min: 0, max: 99 },
      { key: "enemyScore", label: "Enemy team score", kind: "number", group: "Match", min: 0, max: 99 },
      { key: "round", label: "Round", kind: "number", group: "Match", min: 1, max: 99 },
      { key: "description", label: "Match description", kind: "textarea", group: "Match", maxLength: 120 }
    ],
    imageSlots: ["rankIcon", "agentPortrait", "mapArt", "background"],
    defaultText: {
      details: "{mode} · {map} · {score}",
      state: "{agent} · {rankFull}",
      largeText: "{map}",
      smallText: "{rankKind} {rankFull}"
    },
    defaultLargeSlot: "mapArt",
    defaultSmallSlot: "rankIcon",
    defaultTimer: { mode: "elapsed", offsetSec: 0, durationSec: 0 },
    defaultFields: {
      playerLabel: "",
      rank: "Gold",
      tier: 2,
      rankKind: "Current",
      level: 120,
      agent: "Jett",
      map: "Ascent",
      mode: "Competitive",
      status: "In match",
      allyScore: 7,
      enemyScore: 5,
      round: 13,
      description: ""
    },
    publishNotes: [
      APP_NAME_NOTE,
      "Discord renders this as a generic Rich Presence card, not Riot's native Valorant integration.",
      LOCAL_IMAGE_NOTE
    ]
  },
  game: {
    id: "game",
    name: "Video game",
    description: "Any game: what you're doing, party size and play time.",
    defaultActivityType: 0,
    fields: [
      { key: "game", label: "Game name", kind: "text", group: "Game", maxLength: 64, required: true },
      { key: "activity", label: "What you're doing", kind: "text", group: "Game", maxLength: 100 },
      { key: "location", label: "Location / level", kind: "text", group: "Game", maxLength: 100 },
      { key: "partyCurrent", label: "Party size", kind: "number", group: "Party", min: 0, max: 100 },
      { key: "partyMax", label: "Party max", kind: "number", group: "Party", min: 0, max: 100 }
    ],
    imageSlots: ["artwork", "thumbnail", "background"],
    defaultText: { details: "{activity}", state: "{location}", largeText: "{game}", smallText: "" },
    defaultLargeSlot: "artwork",
    defaultSmallSlot: null,
    defaultTimer: { mode: "elapsed", offsetSec: 0, durationSec: 0 },
    defaultFields: { game: "My game", activity: "Exploring", location: "", partyCurrent: 0, partyMax: 0 },
    publishNotes: [APP_NAME_NOTE, LOCAL_IMAGE_NOTE]
  },
  music: {
    id: "music",
    name: "Music listening",
    description: "A Spotify-style listening card with a simulated playback timer.",
    defaultActivityType: 2,
    fields: [
      { key: "track", label: "Track title", kind: "text", group: "Track", maxLength: 100, required: true },
      { key: "artist", label: "Artist", kind: "text", group: "Track", maxLength: 100, required: true },
      { key: "album", label: "Album", kind: "text", group: "Track", maxLength: 100 },
      { key: "listeningStatus", label: "Listening status", kind: "text", group: "Track", maxLength: 60 },
      {
        key: "simulatePlayback",
        label: "Simulate playback timer locally",
        kind: "toggle",
        group: "Playback",
        help: "Moves the preview's progress bar. No audio is played."
      }
    ],
    imageSlots: ["artwork", "background"],
    defaultText: { details: "{track}", state: "by {artist}", largeText: "{album}", smallText: "" },
    defaultLargeSlot: "artwork",
    defaultSmallSlot: null,
    defaultTimer: { mode: "remaining", offsetSec: 42, durationSec: 215 },
    defaultFields: {
      track: "Track title",
      artist: "Artist",
      album: "Album",
      listeningStatus: "",
      simulatePlayback: true
    },
    publishNotes: [
      'Published as "Listening to <your app name>". This is not Spotify\'s native card and no Spotify account data is used.',
      "Track details are values you typed in, not live playback.",
      LOCAL_IMAGE_NOTE
    ]
  },
  streaming: {
    id: "streaming",
    name: "Twitch / streaming",
    description: "A stream card with title, category and simulated viewer count.",
    defaultActivityType: 0,
    fields: [
      { key: "title", label: "Stream title", kind: "text", group: "Stream", maxLength: 120, required: true },
      { key: "channel", label: "Channel name", kind: "text", group: "Stream", maxLength: 40 },
      { key: "category", label: "Game / category", kind: "text", group: "Stream", maxLength: 60 },
      {
        key: "streamStatus",
        label: "Stream status",
        kind: "select",
        group: "Stream",
        options: ["Live", "Starting soon", "Be right back", "Offline"],
        required: true,
        simulated: true
      },
      {
        key: "viewers",
        label: "Viewer count",
        kind: "number",
        group: "Stream",
        min: 0,
        max: 10_000_000,
        simulated: true,
        help: "Simulated. Not read from Twitch."
      },
      {
        key: "includeViewers",
        label: "Include simulated viewer count in published text",
        kind: "toggle",
        group: "Stream",
        help: "Off by default so a made-up number isn't shown as real."
      }
    ],
    imageSlots: ["thumbnail", "background"],
    defaultText: { details: "{title}", state: "{category}", largeText: "{channel}", smallText: "" },
    defaultLargeSlot: "thumbnail",
    defaultSmallSlot: null,
    defaultTimer: { mode: "elapsed", offsetSec: 0, durationSec: 0 },
    defaultFields: {
      title: "Stream title",
      channel: "",
      category: "Just Chatting",
      streamStatus: "Live",
      viewers: 0,
      includeViewers: false
    },
    publishNotes: [
      "Discord's RPC does not allow the Streaming activity type, so this can't appear as a purple \"Live on Twitch\" status. It's published as Playing or Watching.",
      "Stream status and viewer count are simulated, not read from Twitch.",
      LOCAL_IMAGE_NOTE
    ]
  },
  video: {
    id: "video",
    name: "YouTube / video",
    description: "A watching card for a video or show.",
    defaultActivityType: 3,
    fields: [
      { key: "video", label: "Video title", kind: "text", group: "Video", maxLength: 120, required: true },
      { key: "channel", label: "Channel", kind: "text", group: "Video", maxLength: 60 }
    ],
    imageSlots: ["thumbnail", "background"],
    defaultText: { details: "{video}", state: "{channel}", largeText: "", smallText: "" },
    defaultLargeSlot: "thumbnail",
    defaultSmallSlot: null,
    defaultTimer: { mode: "remaining", offsetSec: 0, durationSec: 600 },
    defaultFields: { video: "Video title", channel: "" },
    publishNotes: ['Published as "Watching <your app name>". Not YouTube\'s native integration.', LOCAL_IMAGE_NOTE]
  },
  application: {
    id: "application",
    name: "Custom application",
    description: "Show what you're doing in a non-game app, such as coding or designing.",
    defaultActivityType: 0,
    fields: [
      { key: "app", label: "Application name", kind: "text", group: "Application", maxLength: 64, required: true },
      { key: "task", label: "Current task", kind: "text", group: "Application", maxLength: 100 },
      { key: "project", label: "Project", kind: "text", group: "Application", maxLength: 100 }
    ],
    imageSlots: ["artwork", "background"],
    defaultText: { details: "{task}", state: "{project}", largeText: "{app}", smallText: "" },
    defaultLargeSlot: "artwork",
    defaultSmallSlot: null,
    defaultTimer: { mode: "elapsed", offsetSec: 0, durationSec: 0 },
    defaultFields: { app: "My app", task: "Working", project: "" },
    publishNotes: [APP_NAME_NOTE, LOCAL_IMAGE_NOTE]
  },
  generic: {
    id: "generic",
    name: "Generic Rich Presence",
    description: "Direct control of the documented Rich Presence fields.",
    defaultActivityType: 0,
    fields: [
      { key: "partyCurrent", label: "Party size", kind: "number", group: "Party", min: 0, max: 100 },
      { key: "partyMax", label: "Party max", kind: "number", group: "Party", min: 0, max: 100 }
    ],
    imageSlots: ["large", "small"],
    defaultText: { details: "Details line", state: "State line", largeText: "", smallText: "" },
    defaultLargeSlot: "large",
    defaultSmallSlot: "small",
    defaultTimer: { mode: "none", offsetSec: 0, durationSec: 0 },
    defaultFields: { partyCurrent: 0, partyMax: 0 },
    publishNotes: [APP_NAME_NOTE, LOCAL_IMAGE_NOTE]
  },
  custom: {
    id: "custom",
    name: "Fully custom",
    description: "Define your own fields and use them as {placeholders} in the text lines.",
    defaultActivityType: 0,
    fields: [],
    imageSlots: ["large", "small", "background"],
    defaultText: { details: "{title}", state: "", largeText: "", smallText: "" },
    defaultLargeSlot: "large",
    defaultSmallSlot: "small",
    defaultTimer: { mode: "none", offsetSec: 0, durationSec: 0 },
    defaultFields: { title: "My activity" },
    publishNotes: [APP_NAME_NOTE, LOCAL_IMAGE_NOTE]
  }
};

export const TEMPLATE_ORDER: TemplateId[] = [
  "valorant",
  "game",
  "music",
  "streaming",
  "video",
  "application",
  "generic",
  "custom"
];

export const IMAGE_SLOT_LABELS: Record<ImageSlot, string> = {
  large: "Large image",
  small: "Small image",
  background: "Card background (preview only)",
  rankIcon: "Rank icon",
  agentPortrait: "Agent portrait",
  mapArt: "Map artwork",
  artwork: "Artwork",
  thumbnail: "Thumbnail"
};

export function getFieldDefs(preset: Pick<Preset, "template" | "customFields">): FieldDef[] {
  if (preset.template !== "custom") return [...TEMPLATES[preset.template].fields];
  return preset.customFields.map(f => ({
    key: f.key,
    label: f.label,
    kind: f.kind,
    group: "Custom fields",
    required: !f.optional,
    maxLength: f.kind === "text" ? 120 : undefined
  }));
}

/**
 * New preset with defaults in the user's language. Only free-text values are translated;
 * values backed by fixed options (ranks, statuses…) stay as stored English keys.
 */
export function createPreset(template: TemplateId, id: string, now: number, name?: string, tr: T = en): Preset {
  const t = TEMPLATES[template];
  const fields: Record<string, FieldValue> = { ...t.defaultFields };
  const textKinds = new Set(t.fields.filter(f => f.kind === "text" || f.kind === "textarea").map(f => f.key));
  if (template === "custom") textKinds.add("title");
  for (const [k, v] of Object.entries(fields))
    if (typeof v === "string" && v && textKinds.has(k) && k !== "category") fields[k] = tr(v);
  return {
    id,
    name: name ?? tr("{template} preset", { template: tr(t.name) }),
    template,
    fields,
    customFields: template === "custom" ? [{ key: "title", label: tr("Title"), kind: "text", optional: false }] : [],
    text: {
      details: tr(t.defaultText.details),
      state: tr(t.defaultText.state),
      largeText: tr(t.defaultText.largeText),
      smallText: tr(t.defaultText.smallText)
    },
    images: {},
    largeImageSlot: t.defaultLargeSlot,
    smallImageSlot: t.defaultSmallSlot,
    timer: { ...t.defaultTimer },
    style: { accent: "#8b5cf6", layout: "detailed" },
    publish: { activityType: t.defaultActivityType, statusDisplayType: null, buttons: [] },
    createdAt: now,
    updatedAt: now
  };
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export interface ValidationIssue {
  path: string;
  message: string;
}

/** Discord doesn't document text limits for Rich Presence. 128 is enforced by this app to stay within commonly observed behaviour. */
export const TEXT_LINE_LIMIT = 128;

export function validatePreset(preset: Preset, lists: StudioLists, t: T = en): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const f = preset.fields;
  const add = (path: string, key: string, vars?: Record<string, string | number>) =>
    issues.push({ path, message: t(key, vars) });

  for (const def of getFieldDefs(preset)) {
    if (def.visible && !def.visible(f)) continue;
    const v = f[def.key];
    const path = `fields.${def.key}`;
    // custom field labels are user text, template labels are translatable keys
    const label = preset.template === "custom" ? def.label : t(def.label);
    const empty = v === undefined || v === "" || (typeof v === "number" && Number.isNaN(v));
    if (empty) {
      if (def.required) add(path, "{label} is required", { label });
      continue;
    }
    switch (def.kind) {
      case "number":
        if (typeof v !== "number" || !Number.isInteger(v)) add(path, "{label} must be a whole number", { label });
        else if ((def.min != null && v < def.min) || (def.max != null && v > def.max))
          add(path, "{label} must be between {min} and {max}", { label, min: def.min ?? "", max: def.max ?? "" });
        break;
      case "toggle":
        if (typeof v !== "boolean") add(path, "{label} must be on or off", { label });
        break;
      case "select": {
        const options = def.list ? lists[def.list] : (def.options ?? []);
        if (typeof v !== "string" || !options.includes(v))
          add(path, "{label} must be one of the listed options", { label });
        break;
      }
      default:
        if (typeof v !== "string") add(path, "{label} must be text", { label });
        else if (def.maxLength && v.length > def.maxLength)
          add(path, "{label} is limited to {max} characters", { label, max: def.maxLength });
    }
  }

  if (preset.template === "valorant") issues.push(...validateValorant(f, t));

  if (preset.template === "custom") {
    const keys = preset.customFields.map(c => c.key);
    if (new Set(keys).size !== keys.length) add("customFields", "Custom field keys must be unique");
  }

  const pc = f.partyCurrent,
    pm = f.partyMax;
  if (typeof pc === "number" && typeof pm === "number" && pm > 0 && pc > pm)
    add("fields.partyCurrent", "Party size can't be larger than party max");

  if (preset.timer.mode === "remaining") {
    if (preset.timer.durationSec <= 0) add("timer.durationSec", "Set a duration for the remaining-time timer");
    else if (preset.timer.offsetSec >= preset.timer.durationSec)
      add("timer.offsetSec", "Elapsed time must be shorter than the duration");
  }

  return issues;
}

export function validateValorant(f: Record<string, FieldValue>, t: T = en): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (f.rank === "Radiant") {
    if (f.tier !== undefined && f.tier !== "" && f.tier !== 0)
      issues.push({ path: "fields.tier", message: t("Radiant has no tier") });
  }
  const a = f.allyScore,
    e = f.enemyScore,
    r = f.round;
  if (typeof a === "number" && typeof e === "number" && typeof r === "number" && r > a + e + 1)
    issues.push({
      path: "fields.round",
      message: t("Round {round} is impossible with a {ally}–{enemy} score (max round {max})", {
        round: r,
        ally: a,
        enemy: e,
        max: a + e + 1
      })
    });
  return issues;
}

/* ------------------------------------------------------------------ */
/* Text rendering                                                      */
/* ------------------------------------------------------------------ */

/** Values available as {placeholders}: every field, plus a few computed ones per template. */
export function computeVariables(preset: Preset, t: T = en, locale = "en-US"): Record<string, string> {
  const vars: Record<string, string> = {};
  // values of fixed option lists (ranks, statuses…) are stored in English and shown in the user's language
  const fixedOptions = new Set(
    getFieldDefs(preset)
      .filter(d => d.options)
      .map(d => d.key)
  );
  for (const [k, v] of Object.entries(preset.fields))
    vars[k] = typeof v === "boolean" ? t(v ? "Yes" : "No") : fixedOptions.has(k) ? t(String(v)) : String(v);

  const f = preset.fields;
  if (preset.template === "valorant") {
    const rank = t(String(f.rank ?? ""));
    vars.rankFull = f.rank === "Radiant" || f.tier === undefined || f.tier === "" ? rank : `${rank} ${f.tier}`;
    vars.score =
      typeof f.allyScore === "number" && typeof f.enemyScore === "number" ? `${f.allyScore}–${f.enemyScore}` : "";
  }
  if (preset.template === "streaming") {
    vars.viewers = f.includeViewers
      ? t("{count} viewers", { count: Number(f.viewers ?? 0).toLocaleString(locale) })
      : "";
  }
  return vars;
}

export function renderText(format: string, vars: Record<string, string>): string {
  return format
    .replace(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g, (_, k: string) => vars[k] ?? "")
    .replace(/\s*·\s*(·\s*)+/g, " · ")
    .replace(/^\s*·\s*|\s*·\s*$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function renderPresetText(preset: Preset, t: T = en, locale?: string) {
  const vars = computeVariables(preset, t, locale);
  return {
    details: renderText(preset.text.details, vars),
    state: renderText(preset.text.state, vars),
    largeText: renderText(preset.text.largeText, vars),
    smallText: renderText(preset.text.smallText, vars)
  };
}

/* ------------------------------------------------------------------ */
/* Publishing payload                                                   */
/* ------------------------------------------------------------------ */

/** The activity object sent with SET_ACTIVITY. Only fields documented in Discord's activity object. */
export interface RpcActivity {
  type: PublishableActivityType;
  details?: string;
  state?: string;
  timestamps?: { start?: number; end?: number };
  assets?: { large_image?: string; large_text?: string; small_image?: string; small_text?: string };
  party?: { id: string; size: [number, number] };
  buttons?: { label: string; url: string }[];
  status_display_type?: 0 | 1 | 2;
  instance?: boolean;
}

export interface LocalOnlyItem {
  item: string;
  reason: string;
}

export interface BuiltActivity {
  activity: RpcActivity;
  /** things shown in the preview that won't be sent to Discord */
  localOnly: LocalOnlyItem[];
  /** sent, but Discord's RPC docs don't confirm support, so the outcome depends on Discord's response */
  unverified: string[];
}

function imageValue(ref: ImageRef | undefined, label: string, localOnly: LocalOnlyItem[], t: T): string | undefined {
  if (!ref || ref.kind === "none") return undefined;
  if (ref.kind === "local") {
    localOnly.push({
      item: label,
      reason: t("Local image files can't be published. Use an asset key or a public https URL.")
    });
    return undefined;
  }
  return ref.kind === "asset-key" ? ref.key : ref.url;
}

function clampLine(value: string, label: string, localOnly: LocalOnlyItem[], t: T) {
  if (!value) return undefined;
  if (value.length > TEXT_LINE_LIMIT) {
    localOnly.push({
      item: label,
      reason: t("Shortened to {max} characters for publishing.", { max: TEXT_LINE_LIMIT })
    });
    return value.slice(0, TEXT_LINE_LIMIT - 1) + "…";
  }
  return value;
}

/**
 * The SET_ACTIVITY payload for a preset. `t` translates both the explanations and the
 * values sent to Discord (e.g. a Valorant rank shown as "Or 2" in French).
 */
export function buildActivity(preset: Preset, now: number, t: T = en, locale?: string): BuiltActivity {
  const localOnly: LocalOnlyItem[] = [];
  const unverified: string[] = [];
  const text = renderPresetText(preset, t, locale);
  const slotLabel = (slot: ImageSlot) => t(IMAGE_SLOT_LABELS[slot]);

  const activity: RpcActivity = { type: preset.publish.activityType };
  const details = clampLine(text.details, t("Details line"), localOnly, t);
  const state = clampLine(text.state, t("State line"), localOnly, t);
  if (details) activity.details = details;
  if (state) activity.state = state;

  if (preset.timer.mode === "elapsed") {
    activity.timestamps = { start: now - preset.timer.offsetSec * 1000 };
  } else if (preset.timer.mode === "remaining" && preset.timer.durationSec > 0) {
    const start = now - preset.timer.offsetSec * 1000;
    activity.timestamps = { start, end: start + preset.timer.durationSec * 1000 };
  }

  const assets: NonNullable<RpcActivity["assets"]> = {};
  const large = preset.largeImageSlot
    ? imageValue(preset.images[preset.largeImageSlot], slotLabel(preset.largeImageSlot), localOnly, t)
    : undefined;
  const small = preset.smallImageSlot
    ? imageValue(preset.images[preset.smallImageSlot], slotLabel(preset.smallImageSlot), localOnly, t)
    : undefined;
  if (large) {
    assets.large_image = large;
    const lt = clampLine(text.largeText, t("Large image text"), localOnly, t);
    if (lt) assets.large_text = lt;
  } else if (text.largeText)
    localOnly.push({ item: t("Large image text"), reason: t("Hover text needs a publishable large image.") });
  if (small) {
    assets.small_image = small;
    const st = clampLine(text.smallText, t("Small image text"), localOnly, t);
    if (st) assets.small_text = st;
  } else if (text.smallText)
    localOnly.push({ item: t("Small image text"), reason: t("Hover text needs a publishable small image.") });
  if (Object.keys(assets).length) activity.assets = assets;

  for (const slot of Object.keys(preset.images) as ImageSlot[]) {
    if (slot !== preset.largeImageSlot && slot !== preset.smallImageSlot && preset.images[slot]?.kind !== "none")
      localOnly.push({ item: slotLabel(slot), reason: t("Not mapped to the large or small Rich Presence image.") });
  }

  const pc = preset.fields.partyCurrent,
    pm = preset.fields.partyMax;
  if (typeof pc === "number" && typeof pm === "number" && pc > 0 && pm >= pc) {
    activity.party = { id: `dam-${preset.id}`, size: [pc, pm] };
  }

  if (preset.publish.buttons.length) {
    activity.buttons = preset.publish.buttons.map(b => ({ label: b.label, url: b.url }));
    unverified.push(t("Buttons are documented on the activity object but not in the RPC SET_ACTIVITY reference."));
  }
  if (preset.publish.statusDisplayType != null) activity.status_display_type = preset.publish.statusDisplayType;

  localOnly.push({
    item: t("Card colors and layout"),
    reason: t("Discord renders its own card; styling is preview-only.")
  });
  if (preset.template === "streaming") {
    if (!preset.fields.includeViewers)
      localOnly.push({
        item: t("Viewer count"),
        reason: t("Simulated value, kept local unless you include it in the text.")
      });
    localOnly.push({ item: t("Live indicator"), reason: t("Streaming type isn't allowed through RPC.") });
  }
  if (preset.template === "music" && preset.fields.simulatePlayback)
    localOnly.push({ item: t("Playback simulation"), reason: t("Runs only inside this app.") });

  return { activity, localOnly, unverified };
}
