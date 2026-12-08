import {
  CircleStop,
  Copy,
  Download,
  Eraser,
  FileCode2,
  Play,
  Plus,
  Save,
  Send,
  Sparkles,
  Trash2,
  Undo2,
  Upload
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import type { T } from "@activity-shared/i18n";
import { presetSchema, type Preset, type TemplateId } from "@activity-shared/schemas";
import { buildActivity, TEMPLATE_ORDER, TEMPLATES, validatePreset, type ValidationIssue } from "@activity-shared/templates";

import type { PageId } from "../../components/layout/Shell";
import { SearchInput, Select } from "../../components/ui/form";
import { Dialog, Menu } from "../../components/ui/overlay";
import {
  Badge,
  Button,
  Callout,
  Card,
  CardHeader,
  EmptyState,
  ModeBadge,
  PageHeader
} from "../../components/ui/primitives";
import { cx, formatRelative } from "../../lib/format";
import { call, useAction, useApp, useLocale, useNow, useSnapshot, useT } from "../../lib/store";
import { Editor } from "./Editor";
import { PresetPreview } from "./Preview";

/** Schema errors carry the schema's own messages, which are translation keys where they're custom. */
function schemaIssues(draft: Preset, t: T): ValidationIssue[] {
  const r = presetSchema.safeParse(draft);
  return r.success ? [] : r.error.issues.map(i => ({ path: i.path.map(String).join("."), message: t(i.message) }));
}

function TemplatePicker({ open, onClose, onPick }: { open: boolean; onClose(): void; onPick(t: TemplateId): void }) {
  const t = useT();
  return (
    <Dialog open={open} onClose={onClose} title={t("New preset")} wide>
      <p className="mb-4">
        {t("Pick a template. Each one has its own fields and preview, and you can change everything afterwards.")}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {TEMPLATE_ORDER.map(id => (
          <button
            key={id}
            type="button"
            onClick={() => onPick(id)}
            className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-left transition-colors hover:border-accent/40 hover:bg-accent-soft"
          >
            <div className="font-medium text-fg">{t(TEMPLATES[id].name)}</div>
            <div className="mt-0.5 text-[12px] leading-relaxed text-muted">{t(TEMPLATES[id].description)}</div>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

function ModesPanel({
  draft,
  saved,
  dirty,
  issues,
  navigate
}: {
  draft: Preset;
  saved: Preset;
  dirty: boolean;
  issues: ValidationIssue[];
  navigate(p: PageId): void;
}) {
  const s = useSnapshot();
  const t = useT();
  const locale = useLocale();
  const now = useNow(30000);
  const { run, busy } = useAction();
  const d = s.discord;
  const simulatingThis = s.simulation.presetId === saved.id;
  const pub = d.publication;
  const pubThis = pub.presetId === saved.id;
  const connected = d.connection.state === "ready";
  const [openedAt] = useState(() => Date.now());
  const built = useMemo(() => buildActivity(draft, openedAt, t, locale), [draft, openedAt, t, locale]);
  const [showPayload, setShowPayload] = useState(false);
  const blocked = issues.length
    ? t("Fix the validation issues first.")
    : dirty
      ? t("Save your changes first, so what's published matches what's saved.")
      : null;

  return (
    <Card>
      <CardHeader
        title={t("Operating mode")}
        description={t("Each mode is separate. The app never switches between them on its own.")}
      />
      <div className="divide-y divide-white/[0.055]">
        <section className="space-y-2 px-6 py-5">
          <div className="flex items-center justify-between">
            <div className="font-medium text-fg">{t("A · Local simulation")}</div>
            {simulatingThis ? <ModeBadge kind="simulation" /> : <Badge>{t("Off")}</Badge>}
          </div>
          <p className="text-[12px] leading-relaxed text-muted">
            {t(
              "Runs the preview and timers inside this app. Nobody on Discord can see it. Works without any Discord setup."
            )}
          </p>
          {simulatingThis ? (
            <Button
              size="sm"
              icon={CircleStop}
              onClick={() => run("sim", () => call("simulation:stop"), t("Simulation stopped"))}
            >
              {t("Stop simulation")}
            </Button>
          ) : (
            <Button
              size="sm"
              icon={Play}
              disabled={!!issues.length || dirty}
              title={blocked ?? undefined}
              onClick={() =>
                run("sim", () => call("simulation:start", { presetId: saved.id }), t("Simulating locally"))
              }
            >
              {t("Start simulation")}
            </Button>
          )}
          {s.simulation.presetId && !simulatingThis && (
            <p className="text-[12px] text-faint">{t("Starting here replaces the simulation of another preset.")}</p>
          )}
        </section>

        <section className="space-y-2 px-6 py-5">
          <div className="flex items-center justify-between">
            <div className="font-medium text-fg">{t("B · Publish to Discord")}</div>
            {pubThis && pub.state === "published" ? (
              <Badge tone="ok">{t("Published")}</Badge>
            ) : pubThis && pub.state === "failed" ? (
              <ModeBadge kind="error" />
            ) : connected ? (
              <ModeBadge kind="connected" />
            ) : (
              <Badge>{t("Not connected")}</Badge>
            )}
          </div>
          <p className="text-[12px] leading-relaxed text-muted">
            {t(
              "Sends the documented SET_ACTIVITY command through your own Discord application. It counts as published only when Discord accepts the command."
            )}
          </p>
          {!connected ? (
            <Callout tone="info">
              {d.connection.state === "disabled"
                ? t("Add your application ID and connect first.")
                : t("Connect to Discord first.")}{" "}
              <button className="text-accent-fg hover:underline" onClick={() => navigate("control")}>
                {t("Open Activity Control")}
              </button>
            </Callout>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="primary"
                icon={Send}
                disabled={!!blocked}
                title={blocked ?? undefined}
                loading={busy === "pub" || (pubThis && pub.state === "publishing")}
                onClick={() =>
                  run(
                    "pub",
                    () => call("discord:publish", { presetId: saved.id }),
                    r => (r.publication.state === "published" ? t("Discord accepted the activity") : null)
                  )
                }
              >
                {t("Publish")}
              </Button>
              <Button
                size="sm"
                icon={Eraser}
                disabled={pub.state !== "published"}
                loading={busy === "clr"}
                onClick={() =>
                  run(
                    "clr",
                    () => call("discord:clear"),
                    r => (r.publication.state === "none" ? t("Clear request accepted") : null)
                  )
                }
              >
                {t("Clear activity")}
              </Button>
            </div>
          )}
          {blocked && connected && <p className="text-[12px] text-warn">{blocked}</p>}
          {pubThis && pub.message && (
            <Callout
              tone={pub.state === "failed" ? "bad" : pub.state === "published" ? "accent" : "info"}
              title={pub.state === "failed" ? t("Publishing failed") : undefined}
            >
              {pub.message} {pub.at && <span className="text-faint">({formatRelative(pub.at, now, t, locale)})</span>}
            </Callout>
          )}
          <details
            className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[12px]"
            open={built.localOnly.length > 0 && built.localOnly.length < 4}
          >
            <summary className="cursor-pointer font-medium text-muted">
              {t("What stays local ({count})", { count: built.localOnly.length })}
            </summary>
            <ul className="mt-2 space-y-1">
              {built.localOnly.map(i => (
                <li key={i.item} className="text-muted">
                  <span className="text-fg">{i.item}</span>: {i.reason}
                </li>
              ))}
              {built.unverified.map(u => (
                <li key={u} className="text-warn">
                  {u}
                </li>
              ))}
            </ul>
          </details>
          <Button
            size="sm"
            variant="ghost"
            icon={FileCode2}
            onClick={() => setShowPayload(v => !v)}
            aria-expanded={showPayload}
          >
            {showPayload ? t("Hide payload") : t("Show payload")}
          </Button>
          {showPayload && (
            <pre
              className="max-h-64 overflow-auto rounded-lg border border-white/10 bg-black/40 p-3 font-mono text-[11px] leading-relaxed text-muted"
              data-selectable
            >
              {JSON.stringify(
                { cmd: "SET_ACTIVITY", args: { pid: t("<this app's process id>"), activity: built.activity } },
                null,
                2
              )}
            </pre>
          )}
        </section>

        <section className="space-y-2 px-6 py-5">
          <div className="flex items-center justify-between">
            <div className="font-medium text-fg">{t("C · Real application data")}</div>
            <ModeBadge kind="unsupported" />
          </div>
          <p className="text-[12px] leading-relaxed text-muted">
            {t(
              "Reading live data from Riot, Spotify or Twitch would need each service's own authorized API integration. None is implemented, so every value in a preset is one you entered or one that's simulated."
            )}
          </p>
        </section>
      </div>
    </Card>
  );
}

export function StudioPage({ navigate }: { navigate(p: PageId): void }) {
  const s = useSnapshot();
  const t = useT();
  const locale = useLocale();
  const now = useNow(30000);
  const { confirm, toast } = useApp();
  const { run, busy } = useAction();
  const presets = s.presets.presets;
  const [selectedId, setSelectedId] = useState<string | null>(presets[0]?.id ?? null);
  // local edits of the selected preset; null while it matches what's saved
  const [edits, setEdits] = useState<Preset | null>(null);
  const [query, setQuery] = useState("");
  const [templateFilter, setTemplateFilter] = useState<TemplateId | "all">("all");
  const [picking, setPicking] = useState(false);

  const saved = presets.find(p => p.id === selectedId) ?? null;
  const sameContent = (a: Preset, b: Preset) =>
    JSON.stringify({ ...a, updatedAt: 0 }) === JSON.stringify({ ...b, updatedAt: 0 });
  const dirty = !!edits && !!saved && edits.id === saved.id && !sameContent(edits, saved);
  // without pending edits the editor follows the saved preset, including updates made elsewhere
  const draft = dirty ? edits : saved;
  const setDraft = setEdits;

  const issues = useMemo(
    () => (draft ? [...schemaIssues(draft, t), ...validatePreset(draft, s.presets.lists, t)] : []),
    [draft, s.presets.lists, t]
  );

  const filtered = presets.filter(
    p =>
      (templateFilter === "all" || p.template === templateFilter) &&
      p.name.toLowerCase().includes(query.trim().toLowerCase())
  );

  const select = async (id: string) => {
    if (id === selectedId) return;
    if (
      dirty &&
      !(await confirm({
        title: t("Discard unsaved changes?"),
        body: t("Your edits to “{name}” haven't been saved.", { name: draft?.name ?? "" }),
        confirmLabel: t("Discard"),
        danger: true
      }))
    )
      return;
    setDraft(null);
    setSelectedId(id);
  };

  const save = async () => {
    if (!draft) return;
    const schema = schemaIssues(draft, t);
    if (schema.length) return toast("error", t("Can't save yet"), schema[0]!.message);
    await run("save", () => call("presets:save", draft), t("Preset saved"));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (dirty) void save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const create = async (template: TemplateId) => {
    setPicking(false);
    if (
      dirty &&
      !(await confirm({
        title: t("Discard unsaved changes?"),
        body: t("Creating a new preset will discard your current edits."),
        confirmLabel: t("Discard"),
        danger: true
      }))
    )
      return;
    const p = await run(
      "create",
      () => call("presets:create", { template }),
      t("Created a {template} preset", { template: t(TEMPLATES[template].name) })
    );
    if (p) {
      setDraft(null);
      setSelectedId(p.id);
    }
  };

  const fileOp = async (key: string, fn: () => Promise<{ completed: boolean; message: string }>) => {
    const r = await run(key, fn);
    if (r) toast(r.completed ? "success" : "info", r.message);
  };

  return (
    <>
      <PageHeader
        title={t("Activity Studio")}
        description={t(
          "Design activity cards and preview them locally. Publishing to Discord is a separate step that needs your own Discord application."
        )}
        badges={<ModeBadge kind="simulation" />}
        actions={
          <>
            <Button
              icon={Upload}
              loading={busy === "import"}
              onClick={() => fileOp("import", () => call("presets:import"))}
            >
              {t("Import")}
            </Button>
            <Button
              icon={Download}
              disabled={!presets.length}
              loading={busy === "exportAll"}
              onClick={() => fileOp("exportAll", () => call("presets:export", { ids: presets.map(p => p.id) }))}
            >
              {t("Export all")}
            </Button>
            <Button variant="primary" icon={Plus} onClick={() => setPicking(true)}>
              {t("New preset")}
            </Button>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <Card className="h-fit lg:sticky lg:top-0">
          <div className="space-y-2 border-b border-white/[0.055] p-3">
            <SearchInput value={query} onChange={setQuery} placeholder={t("Search presets")} />
            <Select
              aria-label={t("Filter by template")}
              value={templateFilter}
              onChange={e => setTemplateFilter(e.target.value as TemplateId | "all")}
            >
              <option value="all">{t("All templates")}</option>
              {TEMPLATE_ORDER.map(id => (
                <option key={id} value={id}>
                  {t(TEMPLATES[id].name)}
                </option>
              ))}
            </Select>
          </div>
          {!presets.length ? (
            <EmptyState
              icon={Sparkles}
              title={t("No presets yet")}
              action={
                <Button size="sm" variant="primary" icon={Plus} onClick={() => setPicking(true)}>
                  {t("Create one")}
                </Button>
              }
            >
              {t("Start from Valorant, music, streaming and more.")}
            </EmptyState>
          ) : !filtered.length ? (
            <p className="p-4 text-[13px] text-muted">{t("No presets match.")}</p>
          ) : (
            <ul className="max-h-[calc(100vh-260px)] overflow-y-auto p-1.5" aria-label={t("Presets")}>
              {filtered.map(p => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => void select(p.id)}
                    aria-current={p.id === selectedId ? "true" : undefined}
                    className={cx(
                      "flex w-full flex-col items-start rounded-lg px-3 py-2 text-left transition-colors",
                      p.id === selectedId ? "bg-accent-soft" : "hover:bg-white/[0.03]"
                    )}
                  >
                    <span className="flex w-full items-center gap-2">
                      <span className="truncate text-[13px] font-medium text-fg">{p.name}</span>
                      {s.simulation.presetId === p.id && (
                        <span className="size-1.5 shrink-0 rounded-full bg-accent" title={t("Simulating")} />
                      )}
                      {s.discord.publication.presetId === p.id && s.discord.publication.state === "published" && (
                        <span className="size-1.5 shrink-0 rounded-full bg-ok" title={t("Published")} />
                      )}
                    </span>
                    <span className="text-[11px] text-faint">
                      {t(TEMPLATES[p.template].name)} · {formatRelative(p.updatedAt, now, t, locale)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {!draft || !saved ? (
          <Card>
            <EmptyState
              icon={Sparkles}
              title={presets.length ? t("Select a preset") : t("Create your first preset")}
              action={
                <Button variant="primary" icon={Plus} onClick={() => setPicking(true)}>
                  {t("New preset")}
                </Button>
              }
            >
              {t("The editor and live preview appear here.")}
            </EmptyState>
          </Card>
        ) : (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[minmax(0,1fr)_400px]">
            <Card>
              <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.055] px-6 py-4">
                <div className="min-w-[10rem] flex-1">
                  <h2 className="truncate font-display text-[15px] font-semibold text-fg">
                    {draft.name || t("Untitled")}
                  </h2>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <Badge tone="accent">{t(TEMPLATES[draft.template].name)}</Badge>
                    {dirty && <Badge tone="warn">{t("Unsaved")}</Badge>}
                    {issues.length > 0 && (
                      <Badge tone="bad">
                        {t(issues.length > 1 ? "{n} issues" : "{n} issue", { n: issues.length })}
                      </Badge>
                    )}
                  </div>
                </div>
                <Button size="sm" variant="ghost" icon={Undo2} disabled={!dirty} onClick={() => setEdits(null)}>
                  {t("Revert")}
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  icon={Save}
                  disabled={!dirty}
                  loading={busy === "save"}
                  onClick={save}
                  title="Ctrl+S"
                >
                  {t("Save")}
                </Button>
                <Menu
                  label={t("Preset actions")}
                  items={[
                    {
                      label: t("Duplicate"),
                      icon: Copy,
                      onSelect: async () => {
                        const p = await run(
                          "dup",
                          () => call("presets:duplicate", { id: saved.id }),
                          t("Preset duplicated")
                        );
                        if (p) {
                          setDraft(null);
                          setSelectedId(p.id);
                        }
                      }
                    },
                    {
                      label: t("Export…"),
                      icon: Download,
                      onSelect: () => void fileOp("export", () => call("presets:export", { ids: [saved.id] }))
                    },
                    {
                      label: t("Delete"),
                      icon: Trash2,
                      danger: true,
                      onSelect: async () => {
                        if (
                          await confirm({
                            title: t("Delete “{name}”?", { name: saved.name }),
                            body: t("The preset and any images used only by it are deleted from this computer."),
                            confirmLabel: t("Delete"),
                            danger: true
                          })
                        ) {
                          const ok = await run(
                            "del",
                            () => call("presets:delete", { id: saved.id }),
                            t("Preset deleted")
                          );
                          if (ok !== undefined) setSelectedId(presets.find(p => p.id !== saved.id)?.id ?? null);
                        }
                      }
                    }
                  ]}
                />
              </div>
              {issues.length > 0 && (
                <div className="border-b border-white/[0.055] px-6 py-4">
                  <ul className="space-y-0.5 text-[12px] text-bad">
                    {issues.slice(0, 4).map(i => (
                      <li key={i.path + i.message}>• {i.message}</li>
                    ))}
                    {issues.length > 4 && (
                      <li className="text-faint">{t("…and {n} more", { n: issues.length - 4 })}</li>
                    )}
                  </ul>
                </div>
              )}
              <div className="px-6 py-5">
                <Editor draft={draft} lists={s.presets.lists} issues={issues} onChange={setDraft} />
              </div>
            </Card>

            <div className="space-y-6">
              <Card className="p-4">
                <PresetPreview preset={draft} />
              </Card>
              <ModesPanel draft={draft} saved={saved} dirty={dirty} issues={issues} navigate={navigate} />
            </div>
          </div>
        )}
      </div>

      <TemplatePicker open={picking} onClose={() => setPicking(false)} onPick={create} />
    </>
  );
}
