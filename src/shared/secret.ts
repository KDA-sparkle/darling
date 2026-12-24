import type { SecretSkin, Theme } from './settings'

// Ultra-rare easter-egg skins. Each one is rolled once per launch at its odds;
// once a tier lands it is kept forever and becomes a pickable skin. A skin is
// never forced on the user beyond the "it just dropped" moment: it swaps the
// app icon (window, taskbar, shortcuts) and takes on its own bundled theme
// (wallpaper / colours / font), but the user can switch back to the base look.

/** Per-launch odds that a tier drops (independent rolls). */
export const SECRET_ROLL: Record<Exclude<SecretSkin, 'none'>, number> = {
  s500k: 1 / 500_000,
  s1b: 1 / 1_000_000_000
}

/** The theme each secret skin wears. The base skin keeps the user's theme. */
export const SKIN_THEME: Record<Exclude<SecretSkin, 'none'>, Theme> = {
  s500k: 'yandere',
  s1b: 'crimson'
}

/** Effective theme for display: a secret skin forces its own look. */
export function effectiveTheme(skin: SecretSkin, theme: Theme): Theme {
  return skin === 'none' ? theme : SKIN_THEME[skin]
}
