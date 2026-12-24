import type { SecretSkin, Theme } from './settings'

// Ultra-rare easter-egg skins. Each one is rolled once per launch at its odds;
// once a tier lands it is kept forever and becomes a pickable skin. A skin is
// never forced on the user beyond the "it just dropped" moment: it swaps the
// app icon (window, taskbar, shortcuts) and takes on its OWN bundled theme
// (its own wallpaper / colours / font), but the user can switch the skin back
// to 'none' to return to the normal icon and their chosen theme.

/** Per-launch odds that a tier drops (independent rolls). */
export const SECRET_ROLL: Record<Exclude<SecretSkin, 'none'>, number> = {
  s500k: 1 / 500_000,
  s1b: 1 / 1_000_000_000
}

// The secret tiers wear their own dedicated themes (not a reuse of yandere /
// crimson): each has its own palette, font and self-contained wallpaper, so the
// look is unmistakable and no base-theme backdrop can bleed through underneath.
export const SECRET_THEMES = ['secret500k', 'secret1b'] as const
export type SecretTheme = (typeof SECRET_THEMES)[number]

/** The dedicated theme each secret skin wears. The base skin keeps the user's theme. */
export const SKIN_THEME: Record<Exclude<SecretSkin, 'none'>, SecretTheme> = {
  s500k: 'secret500k',
  s1b: 'secret1b'
}

/**
 * Effective theme for display: a secret skin forces its own dedicated theme,
 * otherwise the user's chosen theme is used as-is. The return widens past Theme
 * because the secret themes live outside the user-pickable THEMES list (they are
 * skin-bound), yet drive the same [data-theme] attribute and CSS.
 */
export function effectiveTheme(skin: SecretSkin, theme: Theme): Theme | SecretTheme {
  return skin === 'none' ? theme : SKIN_THEME[skin]
}
