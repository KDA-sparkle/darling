import type { ActivityKind, CatalogEntry, EntrySource, Profile } from "./schemas";
import { N_ } from "./i18n";

export type SortKey = "name" | "lastObserved" | "created";

export interface CatalogQuery {
  text: string;
  source: EntrySource | "all";
  kind: ActivityKind | "all";
  favoritesOnly: boolean;
  includeHidden: boolean;
  category: string | "all";
  sort: SortKey;
}

export const defaultCatalogQuery: CatalogQuery = {
  text: "",
  source: "all",
  kind: "all",
  favoritesOnly: false,
  includeHidden: false,
  category: "all",
  sort: "name"
};

export function filterCatalog(entries: readonly CatalogEntry[], q: CatalogQuery, profile: Profile): CatalogEntry[] {
  const text = q.text.trim().toLowerCase();
  const fav = new Set(profile.favorites);
  const hidden = new Set(profile.hidden);

  const result = entries.filter(e => {
    if (!q.includeHidden && hidden.has(e.id)) return false;
    if (q.favoritesOnly && !fav.has(e.id)) return false;
    if (q.source !== "all" && e.source !== q.source) return false;
    if (q.kind !== "all" && e.kind !== q.kind) return false;
    if (q.category !== "all" && profile.entryCategory[e.id] !== q.category) return false;
    if (!text) return true;
    return (
      e.name.toLowerCase().includes(text) ||
      (e.applicationId?.includes(text) ?? false) ||
      (profile.labels[e.id]?.some(l => l.toLowerCase().includes(text)) ?? false)
    );
  });

  const byName = (a: CatalogEntry, b: CatalogEntry) => a.name.localeCompare(b.name, "en", { sensitivity: "base" });
  result.sort((a, b) => {
    if (q.sort === "lastObserved") {
      // entries never observed by Discord sort last
      const d = (b.lastObservedAt ?? -1) - (a.lastObservedAt ?? -1);
      return d || byName(a, b);
    }
    if (q.sort === "created") return b.createdAt - a.createdAt || byName(a, b);
    return byName(a, b);
  });
  return result;
}

export const KIND_LABELS: Record<ActivityKind, string> = {
  playing: N_("Playing"),
  streaming: N_("Streaming"),
  listening: N_("Listening"),
  watching: N_("Watching"),
  competing: N_("Competing"),
  other: N_("Other")
};

export const SOURCE_LABELS: Record<EntrySource, string> = {
  manual: N_("Added manually"),
  studio: N_("Published by Activity Studio")
};
