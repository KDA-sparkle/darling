import { fr } from "./i18n.fr";

/**
 * Minimal i18n: the English text is the key. Other languages map English → translation;
 * a missing translation falls back to English. `{name}` placeholders are filled from `vars`.
 */

export const LANGUAGES = ["en", "fr"] as const;
export type Lang = (typeof LANGUAGES)[number];

export type Vars = Record<string, string | number>;
export type T = (key: string, vars?: Vars) => string;

const DICTIONARIES: Record<Lang, Record<string, string>> = { en: {}, fr };

export const LANGUAGE_NAMES: Record<Lang, string> = { en: "English", fr: "Français" };

export function interpolate(s: string, vars?: Vars) {
  if (!vars) return s;
  return s.replace(/\{([a-zA-Z0-9_]+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export function translate(lang: Lang, key: string, vars?: Vars): string {
  return interpolate(DICTIONARIES[lang][key] ?? key, vars);
}

export const makeT =
  (lang: Lang): T =>
  (key, vars) =>
    translate(lang, key, vars);

/** English with interpolation; the default wherever no language is known (tests, logs). */
export const en: T = makeT("en");

export function hasTranslation(lang: Lang, key: string) {
  return lang === "en" || key in DICTIONARIES[lang];
}

export const LOCALES: Record<Lang, string> = { en: "en-GB", fr: "fr-FR" };

/** An error whose message is shown to the user, translated at the IPC boundary. */
export class LocalizedError extends Error {
  constructor(
    readonly key: string,
    readonly vars?: Vars
  ) {
    super(interpolate(key, vars));
  }
}

/** Marks a constant string as a translation key without translating it yet (translated where it's displayed). */
export const N_ = <S extends string>(s: S): S => s;
