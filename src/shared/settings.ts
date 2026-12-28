import { z } from 'zod'
import { DECORS, FESTIVE_MODES } from './festive'

export const LANGS = ['fr', 'en'] as const
export type Lang = (typeof LANGS)[number]

// "sober" is the neutral, serious default. "yandere" re-skins everything in the
// violet / rose / blood-red identity shared by the original apps. The others are
// alternative dark palettes (purely additive, none touch the yandere effects).
export const THEMES = ['sober', 'light', 'obsidian', 'midnight', 'cyber', 'crimson', 'yandere'] as const
export type Theme = (typeof THEMES)[number]

export const ACCENTS = ['indigo', 'violet', 'rose', 'blood', 'cyan', 'emerald'] as const
export type Accent = (typeof ACCENTS)[number]

// Ultra-rare easter-egg skins the user can display once unlocked: 'none' is the
// normal app icon + the user's theme; 's500k' and 's1b' are the rolled tiers.
export const SECRET_SKINS = ['none', 's500k', 's1b'] as const
export type SecretSkin = (typeof SECRET_SKINS)[number]

export const SettingsSchema = z.object({
  lang: z.enum(LANGS).default('fr'),
  theme: z.enum(THEMES).default('sober'),
  accent: z.enum(ACCENTS).default('indigo'),
  compact: z.boolean().default(false),
  reduceMotion: z.boolean().default(false),
  // Holiday decor behind the pages. 'auto' follows the calendar, 'off' never,
  // 'on' shows the admin's `decor` (see shared/festive). Purely decorative.
  festive: z.enum(FESTIVE_MODES).default('auto'),
  decor: z.enum(DECORS).catch('noel').default('noel'),
  // Last admin status the server confirmed, so it holds on an offline start.
  ownerKnown: z.boolean().default(false),
  sidebarCollapsed: z.boolean().default(false),
  // Legacy: never had any effect, kept because saved workspaces contain it. It
  // defaulted to true, so closeToTray is a separate key that people opt into.
  minimizeToTray: z.boolean().default(true),
  closeToTray: z.boolean().default(false),
  launchAtLogin: z.boolean().default(false),
  keepAwake: z.boolean().default(false),
  launchCount: z.number().int().nonnegative().default(0),
  // Ultra-rare easter egg: rolled once per launch. secretIcon marks the 1-in-a-
  // billion tier as unlocked, secret500k the 1-in-500k tier. Both stay true once
  // landed. secretSkin is which unlocked skin is currently shown (its icon + its
  // own theme); 'none' keeps the normal icon and the user's theme.
  secretIcon: z.boolean().default(false),
  secret500k: z.boolean().default(false),
  secretSkin: z.enum(SECRET_SKINS).default('none'),
  // App identity / admin: anonymous per-install id (presence) and the user-facing
  // switch for the presence heartbeat. The Discord account link lives server-side.
  installId: z.string().default(''),
  // local to this install: a sign-out the server has not confirmed, and its last ban answer
  logoutPending: z.boolean().default(false),
  // the id was created by a version that keeps it out of backups, and is not linked yet
  installIdNew: z.boolean().default(false),
  installBanned: z.boolean().default(false),
  telemetry: z.boolean().default(true),
  // Module Manager: ids hidden from the sidebar/dashboard, and a custom order.
  hiddenModules: z.array(z.string()).default([]),
  moduleOrder: z.array(z.string()).default([]),
  // Pinned module ids (shown in a Favourites group at the top of the sidebar).
  pinnedModules: z.array(z.string()).default([]),
  // Sidebar group keys the user has collapsed (dropdown closed).
  collapsedGroups: z.array(z.string()).default([])
})

export type Settings = z.infer<typeof SettingsSchema>

export const DEFAULT_SETTINGS: Settings = SettingsSchema.parse({})
