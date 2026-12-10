import { Eye, EyeOff, History, Info, LayoutGrid, Plus, RotateCcw, Star, Tag, Trash2, X } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";

import { defaultCatalogQuery, filterCatalog, KIND_LABELS, SOURCE_LABELS, type CatalogQuery } from "@activity-shared/catalog";
import type { ActivityKind, CatalogEntry } from "@activity-shared/schemas";

import { Field, Input, SearchInput, Select, Switch, Textarea } from "../components/ui/form";
import { Dialog, Tooltip } from "../components/ui/overlay";
import {
  Badge,
  Button,
  Callout,
  Card,
  CardHeader,
  EmptyState,
  IconButton,
  KV,
  ModeBadge,
  PageHeader
} from "../components/ui/primitives";
import { cx, formatDateTime, formatRelative } from "../lib/format";
import { profileName } from "../lib/labels";
import { call, useAction, useApp, useLocale, useNow, useSnapshot, useT } from "../lib/store";
import { HISTORY_LABELS } from "./Dashboard";

const KINDS = Object.keys(KIND_LABELS) as ActivityKind[];

function AddEntryDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const t = useT();
  const { run, busy } = useAction();
  const [name, setName] = useState("");
  const [appId, setAppId] = useState("");
  const [kind, setKind] = useState<ActivityKind>("playing");
  const appIdInvalid = appId !== "" && !/^\d{17,20}$/.test(appId);

  const submit = async () => {
    const r = await run(
      "add",
      () => call("catalog:add", { name, applicationId: appId || null, kind }),
      e => t("Added “{name}”", { name: e.name })
    );
    if (r) {
      setName("");
      setAppId("");
      onClose();
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("Add a catalogue entry")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button variant="primary" disabled={!name.trim() || appIdInvalid} loading={busy === "add"} onClick={submit}>
            {t("Add entry")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p>{t("Entries you add are local records. Adding an entry doesn't tell Discord anything.")}</p>
        <Field label={t("Name")} htmlFor="entry-name">
          <Input
            id="entry-name"
            value={name}
            maxLength={100}
            onChange={e => setName(e.target.value)}
            autoFocus
            placeholder={t("e.g. Valorant")}
          />
        </Field>
        <Field
          label={t("Application ID (optional)")}
          htmlFor="entry-app"
          error={appIdInvalid ? t("An application ID is a 17-20 digit number") : undefined}
          hint={t("The public ID of a Discord application, if you know it.")}
        >
          <Input
            id="entry-app"
            value={appId}
            onChange={e => setAppId(e.target.value.trim())}
            invalid={appIdInvalid}
            inputMode="numeric"
          />
        </Field>
        <Field label={t("Activity type")} htmlFor="entry-kind">
          <Select id="entry-kind" value={kind} onChange={e => setKind(e.target.value as ActivityKind)}>
            {KINDS.map(k => (
              <option key={k} value={k}>
                {t(KIND_LABELS[k])}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </Dialog>
  );
}

function LabelEditor({ entryId, labels }: { entryId: string; labels: string[] }) {
  const t = useT();
  const [draft, setDraft] = useState("");
  const { run } = useAction();
  const save = (next: string[]) => run("labels", () => call("profile:entryPrefs", { entryId, labels: next }));
  const add = () => {
    const l = draft.trim().slice(0, 24);
    if (!l || labels.includes(l) || labels.length >= 8) return;
    void save([...labels, l]);
    setDraft("");
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {labels.map(l => (
          <span
            key={l}
            className="inline-flex items-center gap-1 rounded-md border border-accent/25 bg-accent-soft px-2 py-0.5 text-[12px] text-accent-fg"
          >
            {l}
            <button
              type="button"
              aria-label={t("Remove label {label}", { label: l })}
              onClick={() => save(labels.filter(x => x !== l))}
              className="opacity-70 hover:opacity-100"
            >
              <X className="size-3" />
            </button>
          </span>
        ))}
        {!labels.length && <span className="text-[12px] text-faint">{t("No labels")}</span>}
      </div>
      <div className="flex gap-2">
        <Input
          value={draft}
          maxLength={24}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => e.key === "Enter" && add()}
          placeholder={t("Add a label")}
          aria-label={t("New label")}
          disabled={labels.length >= 8}
        />
        <Button size="sm" onClick={add} disabled={!draft.trim() || labels.length >= 8}>
          {t("Add")}
        </Button>
      </div>
    </div>
  );
}

function DetailPanel({ entry, onClose }: { entry: CatalogEntry; onClose(): void }) {
  const s = useSnapshot();
  const t = useT();
  const locale = useLocale();
  const { confirm } = useApp();
  const { run, busy } = useAction();
  const profile = s.profiles.profiles.find(p => p.id === s.profiles.activeProfileId)!;
  const [name, setName] = useState(entry.name);
  const [notes, setNotes] = useState(entry.notes);
  const [newCat, setNewCat] = useState("");
  const fav = profile.favorites.includes(entry.id);
  const hidden = profile.hidden.includes(entry.id);
  const category = profile.entryCategory[entry.id] ?? "";
  const dirty = name.trim() !== entry.name || notes !== entry.notes;

  return (
    <Card className="sticky top-0 animate-rise">
      <CardHeader
        title={entry.name}
        description={t(SOURCE_LABELS[entry.source])}
        actions={<IconButton label={t("Close details")} icon={X} onClick={onClose} />}
      />
      <div className="space-y-5 px-6 py-5">
        <dl className="divide-y divide-white/[0.055]">
          <KV label={t("Application ID")} mono>
            {entry.applicationId ?? t("Not provided")}
          </KV>
          <KV label={t("Activity type")}>{t(KIND_LABELS[entry.kind])}</KV>
          <KV label={t("Source")}>
            {entry.source === "studio" ? t("Discord accepted a Studio publication") : t("Entered by you")}
          </KV>
          <KV label={t("Last observed")}>
            {entry.lastObservedAt ? formatDateTime(entry.lastObservedAt, locale) : t("Never observed by Discord")}
          </KV>
          <KV label={t("Added")}>{formatDateTime(entry.createdAt, locale)}</KV>
        </dl>

        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[12px] font-semibold tracking-tight text-muted">
            {t("Local preferences")} <ModeBadge kind="local" />
          </div>
          <Switch
            label={t("Favorite")}
            checked={fav}
            onChange={v => run("fav", () => call("profile:entryPrefs", { entryId: entry.id, favorite: v }))}
          />
          <Switch
            label={t("Hide from this app")}
            description={t("Hides the entry from this app's dashboard and lists. Discord is not affected.")}
            checked={hidden}
            onChange={v => run("hide", () => call("profile:entryPrefs", { entryId: entry.id, hidden: v }))}
          />
        </div>

        <Field label={t("Labels")}>
          <LabelEditor entryId={entry.id} labels={profile.labels[entry.id] ?? []} />
        </Field>

        <Field label={t("Category")} htmlFor="entry-cat">
          <div className="flex gap-2">
            <Select
              id="entry-cat"
              value={category}
              onChange={e =>
                run("cat", () => call("profile:entryPrefs", { entryId: entry.id, category: e.target.value || null }))
              }
            >
              <option value="">{t("No category")}</option>
              {profile.categories.map(c => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
          <div className="mt-2 flex gap-2">
            <Input
              value={newCat}
              maxLength={32}
              onChange={e => setNewCat(e.target.value)}
              placeholder={t("New category")}
              aria-label={t("New category")}
            />
            <Button
              size="sm"
              disabled={!newCat.trim()}
              onClick={async () => {
                const r = await run("newcat", () =>
                  call("profile:entryPrefs", { entryId: entry.id, category: newCat.trim() })
                );
                if (r) setNewCat("");
              }}
            >
              {t("Create & assign")}
            </Button>
          </div>
        </Field>

        <div className="space-y-3 border-t border-white/[0.055] pt-4">
          <Field label={t("Name")} htmlFor="entry-edit-name">
            <Input
              id="entry-edit-name"
              value={name}
              maxLength={100}
              onChange={e => setName(e.target.value)}
              disabled={entry.source === "studio"}
            />
          </Field>
          <Field label={t("Notes")} htmlFor="entry-notes">
            <Textarea id="entry-notes" value={notes} maxLength={500} onChange={e => setNotes(e.target.value)} />
          </Field>
          <Button
            size="sm"
            variant="primary"
            disabled={!dirty || !name.trim()}
            loading={busy === "save"}
            onClick={() =>
              run(
                "save",
                () => call("catalog:update", { id: entry.id, patch: { name: name.trim(), notes } }),
                t("Entry saved")
              )
            }
          >
            {t("Save changes")}
          </Button>
        </div>

        <div className="flex flex-wrap gap-2 border-t border-white/[0.055] pt-4">
          <Button
            size="sm"
            icon={RotateCcw}
            onClick={async () => {
              if (
                await confirm({
                  title: t("Reset local preferences?"),
                  body: t("Removes favorite, hidden, labels and category for “{entry}” in the “{profile}” profile.", {
                    entry: entry.name,
                    profile: profileName(profile, t)
                  }),
                  confirmLabel: t("Reset")
                })
              )
                void run("reset", () => call("profile:resetEntry", { entryId: entry.id }), t("Preferences reset"));
            }}
          >
            {t("Reset preferences")}
          </Button>
          <Button
            size="sm"
            variant="danger"
            icon={Trash2}
            onClick={async () => {
              if (
                await confirm({
                  title: t("Remove entry?"),
                  body: t("“{name}” and its preferences in every profile will be deleted from this computer.", {
                    name: entry.name
                  }),
                  confirmLabel: t("Remove"),
                  danger: true
                })
              ) {
                const ok = await run("remove", () => call("catalog:remove", { id: entry.id }), t("Entry removed"));
                if (ok !== undefined) onClose();
              }
            }}
          >
            {t("Remove entry")}
          </Button>
        </div>
      </div>
    </Card>
  );
}

export function ActivitiesPage() {
  const now = useNow(30000);
  const s = useSnapshot();
  const t = useT();
  const locale = useLocale();
  const { confirm } = useApp();
  const { run } = useAction();
  const profile = s.profiles.profiles.find(p => p.id === s.profiles.activeProfileId)!;
  const [q, setQ] = useState<CatalogQuery>(defaultCatalogQuery);
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const deferredText = useDeferredValue(q.text);

  const results = useMemo(
    () => filterCatalog(s.catalog.entries, { ...q, text: deferredText }, profile),
    [s.catalog.entries, q, deferredText, profile]
  );
  const selectedEntry = s.catalog.entries.find(e => e.id === selected);
  const set = <K extends keyof CatalogQuery>(k: K, v: CatalogQuery[K]) => setQ(prev => ({ ...prev, [k]: v }));
  const filtersActive =
    JSON.stringify({ ...q, text: "" }) !== JSON.stringify({ ...defaultCatalogQuery, text: "" }) || !!q.text;
  const historyCount = s.catalog.history.length;

  return (
    <>
      <PageHeader
        title={t("Activities")}
        description={t(
          "A local catalogue of games and apps. Entries come from what you add and from presets Discord accepted from Activity Studio."
        )}
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>
            {t("Add entry")}
          </Button>
        }
      />

      <Callout tone="accent" icon={Info} title={t("Why there's no automatic game list")}>
        {t(
          "Discord's documented APIs don't let an external app read the games Discord detects. This catalogue lists only what you add yourself and the presets Discord accepted. It isn't generated from the processes running on your PC."
        )}
      </Callout>

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <SearchInput
          value={q.text}
          onChange={v => set("text", v)}
          placeholder={t("Search name, application ID or label")}
          className="w-72"
        />
        <Select
          aria-label={t("Filter by source")}
          value={q.source}
          onChange={e => set("source", e.target.value as CatalogQuery["source"])}
        >
          <option value="all">{t("All sources")}</option>
          <option value="manual">{t("Added manually")}</option>
          <option value="studio">{t("Published by Studio")}</option>
        </Select>
        <Select
          aria-label={t("Filter by activity type")}
          value={q.kind}
          onChange={e => set("kind", e.target.value as CatalogQuery["kind"])}
        >
          <option value="all">{t("All types")}</option>
          {KINDS.map(k => (
            <option key={k} value={k}>
              {t(KIND_LABELS[k])}
            </option>
          ))}
        </Select>
        <Select aria-label={t("Filter by category")} value={q.category} onChange={e => set("category", e.target.value)}>
          <option value="all">{t("All categories")}</option>
          {profile.categories.map(c => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
        <Select
          aria-label={t("Sort")}
          value={q.sort}
          onChange={e => set("sort", e.target.value as CatalogQuery["sort"])}
        >
          <option value="name">{t("Sort by name")}</option>
          <option value="lastObserved">{t("Sort by last observed")}</option>
          <option value="created">{t("Sort by date added")}</option>
        </Select>
        <Button
          size="sm"
          variant={q.favoritesOnly ? "outline" : "ghost"}
          icon={Star}
          aria-pressed={q.favoritesOnly}
          onClick={() => set("favoritesOnly", !q.favoritesOnly)}
        >
          {t("Favorites")}
        </Button>
        <Button
          size="sm"
          variant={q.includeHidden ? "outline" : "ghost"}
          icon={q.includeHidden ? Eye : EyeOff}
          aria-pressed={q.includeHidden}
          onClick={() => set("includeHidden", !q.includeHidden)}
        >
          {q.includeHidden ? t("Showing hidden") : t("Hidden excluded")}
        </Button>
        {filtersActive && (
          <Button size="sm" variant="ghost" onClick={() => setQ(defaultCatalogQuery)}>
            {t("Clear filters")}
          </Button>
        )}
      </div>

      <div className={cx("mt-6 grid gap-6", selectedEntry && "xl:grid-cols-[minmax(0,1fr)_400px]")}>
        <Card>
          {!s.catalog.entries.length ? (
            <EmptyState
              icon={LayoutGrid}
              title={t("The catalogue is empty")}
              action={
                <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>
                  {t("Add your first entry")}
                </Button>
              }
            >
              {t("Add the games and apps you care about to organize them with favorites, labels and categories.")}
            </EmptyState>
          ) : !results.length ? (
            <EmptyState
              title={t("No entries match")}
              action={
                <Button size="sm" onClick={() => setQ(defaultCatalogQuery)}>
                  {t("Clear filters")}
                </Button>
              }
            >
              {t("Try a different search or filter.")}
            </EmptyState>
          ) : (
            <table className="w-full text-[13px]">
              <thead className="border-b border-white/[0.055] text-left text-[11px] tracking-tight text-faint">
                <tr>
                  <th className="w-10 px-4 py-2.5" />
                  <th className="py-2.5 font-semibold">{t("Name")}</th>
                  <th className="py-2.5 font-semibold">{t("Type")}</th>
                  <th className="py-2.5 font-semibold">{t("Source")}</th>
                  <th className="py-2.5 font-semibold">{t("Labels")}</th>
                  <th className="px-4 py-2.5 text-right font-semibold">{t("Last observed")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.055]">
                {results.map(e => {
                  const fav = profile.favorites.includes(e.id);
                  const isHidden = profile.hidden.includes(e.id);
                  return (
                    <tr
                      key={e.id}
                      tabIndex={0}
                      aria-selected={selected === e.id}
                      onClick={() => setSelected(e.id)}
                      onKeyDown={ev =>
                        (ev.key === "Enter" || ev.key === " ") && (ev.preventDefault(), setSelected(e.id))
                      }
                      className={cx(
                        "cursor-pointer transition-colors hover:bg-white/[0.02] focus:bg-accent-soft focus:outline-none",
                        selected === e.id && "bg-accent-soft",
                        isHidden && "opacity-55"
                      )}
                    >
                      <td className="px-4 py-2.5">
                        <Tooltip content={fav ? t("Remove from favorites") : t("Add to favorites")}>
                          <button
                            type="button"
                            aria-label={
                              fav
                                ? t("Remove {name} from favorites", { name: e.name })
                                : t("Add {name} to favorites", { name: e.name })
                            }
                            aria-pressed={fav}
                            onClick={ev => {
                              ev.stopPropagation();
                              void run("fav", () => call("profile:entryPrefs", { entryId: e.id, favorite: !fav }));
                            }}
                            className={cx("rounded p-0.5", fav ? "text-warn" : "text-faint hover:text-muted")}
                          >
                            <Star className={cx("size-4", fav && "fill-current")} />
                          </button>
                        </Tooltip>
                      </td>
                      <td className="py-2.5">
                        <div className="flex items-center gap-2 font-medium text-fg">
                          {e.name}
                          {isHidden && <Badge>{t("Hidden")}</Badge>}
                        </div>
                        {e.applicationId && <div className="font-mono text-[11px] text-faint">{e.applicationId}</div>}
                      </td>
                      <td className="py-2.5 text-muted">{t(KIND_LABELS[e.kind])}</td>
                      <td className="py-2.5">
                        {e.source === "studio" ? <Badge tone="ok">{t("Studio")}</Badge> : <Badge>{t("Manual")}</Badge>}
                      </td>
                      <td className="py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {profile.entryCategory[e.id] && <Badge tone="info">{profile.entryCategory[e.id]}</Badge>}
                          {(profile.labels[e.id] ?? []).slice(0, 3).map(l => (
                            <Badge key={l} tone="accent" icon={Tag}>
                              {l}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td
                        className="px-4 py-2.5 text-right text-muted"
                        title={e.lastObservedAt ? new Date(e.lastObservedAt).toISOString() : undefined}
                      >
                        {e.lastObservedAt ? formatRelative(e.lastObservedAt, now, t, locale) : "-"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {results.length > 0 && (
            <div className="border-t border-white/[0.055] px-4 py-2 text-[12px] text-faint">
              {t(
                "{shown} of {total} entries · “Last observed” is the last time Discord accepted a Studio publication",
                {
                  shown: results.length,
                  total: s.catalog.entries.length
                }
              )}
            </div>
          )}
        </Card>
        {selectedEntry && (
          <DetailPanel key={selectedEntry.id} entry={selectedEntry} onClose={() => setSelected(null)} />
        )}
      </div>

      <Card className="mt-8">
        <CardHeader
          icon={History}
          title={t("Local history")}
          description={
            t(historyCount === 1 ? "{count} record" : "{count} records", { count: historyCount }) +
            (s.settings.historyEnabled ? "" : t(" · recording is off")) +
            t(". Stored only on this computer.")
          }
          actions={
            <Button
              size="sm"
              variant="danger"
              icon={Trash2}
              disabled={!historyCount}
              onClick={async () => {
                if (
                  await confirm({
                    title: t("Clear history?"),
                    body: t("All local history records will be deleted. Catalogue entries are kept."),
                    confirmLabel: t("Clear history"),
                    danger: true
                  })
                )
                  void run("clear", () => call("catalog:clearHistory"), t("History cleared"));
              }}
            >
              {t("Clear history")}
            </Button>
          }
        />
        {historyCount ? (
          <ul className="max-h-72 divide-y divide-white/[0.055] overflow-y-auto">
            {s.catalog.history.map(h => (
              <li key={h.id} className="flex items-center gap-3 px-6 py-2.5 text-[13px]">
                <span className="w-40 shrink-0 text-faint">{formatDateTime(h.at, locale)}</span>
                <span className="w-44 shrink-0 text-muted">{t(HISTORY_LABELS[h.kind])}</span>
                <span className="min-w-0 flex-1 truncate text-fg">{h.name}</span>
                <span className="min-w-0 truncate text-faint">{h.detail && t(h.detail)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-6 py-5 text-[13px] text-muted">{t("No history records.")}</p>
        )}
      </Card>

      <AddEntryDialog open={adding} onClose={() => setAdding(false)} />
    </>
  );
}
