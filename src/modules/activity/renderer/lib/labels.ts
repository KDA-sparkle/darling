import type { T } from "@activity-shared/i18n";
import type { Profile } from "@activity-shared/schemas";
import { N_ } from "@activity-shared/i18n";

const BUILT_IN_NAMES: Record<NonNullable<Profile["builtIn"]>, string> = {
  gaming: N_("Gaming"),
  private: N_("Private"),
  streaming: N_("Streaming")
};

/** Built-in profiles keep their English name on disk; show it translated unless the user renamed it. */
export function profileName(p: Pick<Profile, "name" | "builtIn">, t: T) {
  return p.builtIn && p.name === BUILT_IN_NAMES[p.builtIn] ? t(p.name) : p.name;
}
