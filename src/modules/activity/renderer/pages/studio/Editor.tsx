import { FolderOpen, Link2, ListChecks, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";

import type { T } from "@activity-shared/i18n";
import {
  httpsUrlSchema,
  type CustomField,
  type FieldValue,
  type ImageRef,
  type ImageSlot,
  type Preset,
  type StudioLists
} from "@activity-shared/schemas";
import {
  computeVariables,
  getFieldDefs,
  IMAGE_SLOT_LABELS,
  renderText,
  TEMPLATES,
  TEXT_LINE_LIMIT,
  type FieldDef,
  type ValidationIssue
} from "@activity-shared/templates";

import { Field, Input, Select, Switch, Tabs, Textarea } from "../../components/ui/form";
import { Dialog } from "../../components/ui/overlay";
import { Badge, Button, Callout, IconButton } from "../../components/ui/primitives";
import { cx } from "../../lib/format";
import { call, useAction, useLocale, useT } from "../../lib/store";
import { Img } from "./Preview";
import { N_ } from "@activity-shared/i18n";

type Tab = "content" | "text" | "images" | "timer" | "publish" | "style";

export interface EditorProps {
  draft: Preset;
  lists: StudioLists;
  issues: ValidationIssue[];
  onChange(next: Preset): void;
}

const issueFor = (issues: ValidationIssue[], path: string) => issues.find(i => i.path === path)?.message;

function FieldInput({
  def,
  value,
  lists,
  onChange,
  error,
  userDefined
}: {
  def: FieldDef;
  value: FieldValue | undefined;
  lists: StudioLists;
  onChange(v: FieldValue | undefined): void;
  error?: string;
  /** labels of custom fields are the user's own text, not translation keys */
  userDefined: boolean;
}) {
  const t = useT();
  const id = `f-${def.key}`;
  const label = userDefined ? def.label : t(def.label);
  const help = def.help ? t(def.help) : undefined;
  const badge = def.simulated ? <Badge tone="accent">{t("Simulated")}</Badge> : undefined;
  if (def.kind === "toggle")
    return <Switch label={label} description={help} checked={value === true} onChange={onChange} badge={badge} />;

  let control;
  if (def.kind === "select") {
    // fixed options are English keys shown translated; editable lists are the user's own names
    const options = def.list ? lists[def.list] : (def.options ?? []);
    const display = (o: string) => (def.list ? o : t(o));
    control = (
      <Select
        id={id}
        value={typeof value === "string" ? value : ""}
        invalid={!!error}
        onChange={e => onChange(e.target.value || undefined)}
      >
        {!def.required && <option value="">—</option>}
        {typeof value === "string" && value && !options.includes(value) && (
          <option value={value}>{t("{value} (not in list)", { value })}</option>
        )}
        {options.map(o => (
          <option key={o} value={o}>
            {display(o)}
          </option>
        ))}
      </Select>
    );
  } else if (def.kind === "number") {
    control = (
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={def.min}
        max={def.max}
        step={1}
        invalid={!!error}
        value={typeof value === "number" ? value : ""}
        onChange={e => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
      />
    );
  } else if (def.kind === "textarea") {
    control = (
      <Textarea
        id={id}
        value={typeof value === "string" ? value : ""}
        maxLength={def.maxLength}
        invalid={!!error}
        onChange={e => onChange(e.target.value)}
      />
    );
  } else {
    control = (
      <Input
        id={id}
        value={typeof value === "string" ? value : ""}
        maxLength={def.maxLength}
        invalid={!!error}
        onChange={e => onChange(e.target.value)}
      />
    );
  }
  return (
    <Field label={label} htmlFor={id} hint={help} error={error} badge={badge}>
      {control}
    </Field>
  );
}

function ContentTab({ draft, lists, issues, onChange }: EditorProps) {
  const t = useT();
  const defs = getFieldDefs(draft).filter(d => !d.visible || d.visible(draft.fields));
  const groups = [...new Set(defs.map(d => d.group))];
  const [listsOpen, setListsOpen] = useState(false);
  const setField = (key: string, v: FieldValue | undefined) => {
    const fields = { ...draft.fields };
    if (v === undefined) delete fields[key];
    else fields[key] = v;
    // Radiant has no tier and its tier field is hidden, so keep the hidden value consistent
    if (draft.template === "valorant" && key === "rank") {
      if (v === "Radiant") delete fields.tier;
      else if (typeof fields.tier !== "number") fields.tier = 1;
    }
    onChange({ ...draft, fields });
  };

  return (
    <div className="space-y-8">
      <Field label={t("Preset name")} htmlFor="preset-name" error={issueFor(issues, "name")}>
        <Input
          id="preset-name"
          value={draft.name}
          maxLength={60}
          onChange={e => onChange({ ...draft, name: e.target.value })}
        />
      </Field>

      {draft.template === "custom" && <CustomFieldsEditor draft={draft} onChange={onChange} />}

      {groups.map(g => (
        <section key={g}>
          <div className="mb-3 flex items-center justify-between">
            <h4 className="text-[12px] font-semibold tracking-tight text-faint">{t(g)}</h4>
            {draft.template === "valorant" && g === "Match" && (
              <Button size="sm" variant="ghost" icon={ListChecks} onClick={() => setListsOpen(true)}>
                {t("Edit maps, agents & modes")}
              </Button>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {defs
              .filter(d => d.group === g)
              .map(d => (
                <div key={d.key} className={cx(d.kind === "textarea" || d.kind === "toggle" ? "sm:col-span-2" : "")}>
                  <FieldInput
                    def={d}
                    value={draft.fields[d.key]}
                    lists={lists}
                    onChange={v => setField(d.key, v)}
                    error={issueFor(issues, `fields.${d.key}`)}
                    userDefined={draft.template === "custom"}
                  />
                </div>
              ))}
          </div>
        </section>
      ))}
      {!defs.length && draft.template !== "custom" && (
        <p className="text-[13px] text-muted">
          {t("This template is driven by the text lines. Edit them in the Text tab.")}
        </p>
      )}
      {listsOpen && <ListsDialog lists={lists} onClose={() => setListsOpen(false)} />}
    </div>
  );
}

function CustomFieldsEditor({ draft, onChange }: { draft: Preset; onChange(p: Preset): void }) {
  const t = useT();
  const set = (customFields: CustomField[]) => onChange({ ...draft, customFields });
  const keyOk = (k: string) => /^[a-zA-Z][a-zA-Z0-9]{0,23}$/.test(k);
  return (
    <section className="rounded-lg border border-white/10 bg-white/[0.03] p-4">
      <div className="mb-3 flex items-center justify-between">
        <h4 className="text-[12px] font-semibold tracking-tight text-faint">{t("Field definitions")}</h4>
        <Button
          size="sm"
          icon={Plus}
          disabled={draft.customFields.length >= 20}
          onClick={() => {
            let n = draft.customFields.length + 1;
            while (draft.customFields.some(f => f.key === `field${n}`)) n++;
            set([
              ...draft.customFields,
              { key: `field${n}`, label: t("Field {n}", { n }), kind: "text", optional: true }
            ]);
          }}
        >
          {t("Add field")}
        </Button>
      </div>
      <div className="space-y-2">
        {draft.customFields.map((f, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_110px_auto_auto] items-center gap-2">
            <Input
              aria-label={t("Field key")}
              value={f.key}
              invalid={!keyOk(f.key)}
              maxLength={24}
              onChange={e => set(draft.customFields.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))}
            />
            <Input
              aria-label={t("Field label")}
              value={f.label}
              maxLength={40}
              onChange={e => set(draft.customFields.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
            />
            <Select
              aria-label={t("Field type")}
              value={f.kind}
              onChange={e =>
                set(
                  draft.customFields.map((x, j) =>
                    j === i ? { ...x, kind: e.target.value as CustomField["kind"] } : x
                  )
                )
              }
            >
              <option value="text">{t("Text")}</option>
              <option value="number">{t("Number")}</option>
              <option value="toggle">{t("Toggle")}</option>
            </Select>
            <label className="flex items-center gap-1.5 text-[12px] text-muted">
              <input
                type="checkbox"
                className="accent-[var(--accent)]"
                checked={f.optional}
                onChange={e =>
                  set(draft.customFields.map((x, j) => (j === i ? { ...x, optional: e.target.checked } : x)))
                }
              />
              {t("Optional")}
            </label>
            <IconButton
              label={t("Remove field {name}", { name: f.label })}
              icon={Trash2}
              onClick={() => set(draft.customFields.filter((_, j) => j !== i))}
            />
          </div>
        ))}
      </div>
      <p className="mt-3 text-[12px] text-faint">
        {t("Use a field in the text lines as")} <code className="font-mono text-accent-fg">{"{key}"}</code>.{" "}
        {t("Keys start with a letter and use letters and digits only.")}
      </p>
    </section>
  );
}

function ListsDialog({ lists, onClose }: { lists: StudioLists; onClose(): void }) {
  const t = useT();
  const { run, busy } = useAction();
  const [draft, setDraft] = useState({
    valorantMaps: lists.valorantMaps.join("\n"),
    valorantAgents: lists.valorantAgents.join("\n"),
    valorantModes: lists.valorantModes.join("\n")
  });
  const parse = (v: string) =>
    v
      .split("\n")
      .map(x => x.trim())
      .filter(Boolean);
  const invalid = (Object.values(draft) as string[]).some(v => !parse(v).length || parse(v).some(x => x.length > 32));
  return (
    <Dialog
      open
      wide
      onClose={onClose}
      title={t("Maps, agents & game modes")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={invalid}
            loading={busy === "lists"}
            onClick={async () => {
              const r = await run(
                "lists",
                () =>
                  call("presets:updateLists", {
                    valorantMaps: parse(draft.valorantMaps),
                    valorantAgents: parse(draft.valorantAgents),
                    valorantModes: parse(draft.valorantModes)
                  }),
                t("Lists saved")
              );
              if (r) onClose();
            }}
          >
            {t("Save lists")}
          </Button>
        </>
      }
    >
      <p className="mb-4">
        {t(
          "One item per line, up to 32 characters each. Edit these when new maps or agents are released. Presets keep their current value even if you remove it from a list."
        )}
      </p>
      <div className="grid grid-cols-3 gap-3">
        {(
          [
            ["valorantMaps", N_("Maps")],
            ["valorantAgents", N_("Agents")],
            ["valorantModes", N_("Game modes")]
          ] as const
        ).map(([k, label]) => (
          <Field key={k} label={t(label)} htmlFor={`list-${k}`}>
            <Textarea
              id={`list-${k}`}
              className="h-72 font-mono text-[12px]"
              value={draft[k]}
              onChange={e => setDraft(d => ({ ...d, [k]: e.target.value }))}
            />
          </Field>
        ))}
      </div>
    </Dialog>
  );
}

const TEXT_LINES: [keyof Preset["text"], string, string][] = [
  ["details", N_("Details (first line)"), N_("What you're doing")],
  ["state", N_("State (second line)"), N_("Status, party, artist…")],
  ["largeText", N_("Large image hover text"), N_("Shown when hovering the large image")],
  ["smallText", N_("Small image hover text"), N_("Shown when hovering the small image")]
];

function TextTab({ draft, onChange }: EditorProps) {
  const t = useT();
  const locale = useLocale();
  const vars = computeVariables(draft, t, locale);
  const keys = Object.keys(vars);
  const [focused, setFocused] = useState<keyof Preset["text"]>("details");
  const insert = (key: string) =>
    onChange({ ...draft, text: { ...draft.text, [focused]: `${draft.text[focused]}{${key}}` } });
  return (
    <div className="space-y-6">
      <div>
        <div className="mb-2 text-[12px] text-muted">{t("Insert a value into the selected line:")}</div>
        <div className="flex flex-wrap gap-1.5">
          {keys.map(k => (
            <button
              key={k}
              type="button"
              onClick={() => insert(k)}
              className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[12px] text-accent-fg hover:border-accent/40"
              title={vars[k] || t("(empty)")}
            >
              {`{${k}}`}
            </button>
          ))}
        </div>
      </div>
      {TEXT_LINES.map(([k, label, hint]) => {
        const out = renderText(draft.text[k], vars);
        const over = out.length > TEXT_LINE_LIMIT;
        return (
          <Field key={k} label={t(label)} htmlFor={`t-${k}`} hint={t(hint)}>
            <Input
              id={`t-${k}`}
              value={draft.text[k]}
              maxLength={256}
              onFocus={() => setFocused(k)}
              onChange={e => onChange({ ...draft, text: { ...draft.text, [k]: e.target.value } })}
              className={cx(focused === k && "border-accent/50")}
            />
            <div className={cx("flex justify-between text-[12px]", over ? "text-warn" : "text-faint")}>
              <span className="truncate">→ {out || t("(empty, not sent)")}</span>
              <span className="shrink-0 tabular-nums">
                {out.length}/{TEXT_LINE_LIMIT}
              </span>
            </div>
          </Field>
        );
      })}
      <p className="text-[12px] text-faint">
        {t(
          "Lines longer than {max} characters are shortened when published. Discord doesn't document a limit; this one is set by the app to stay safe.",
          { max: TEXT_LINE_LIMIT }
        )}
      </p>
    </div>
  );
}

function ImageSlotEditor({ draft, slot, onChange }: { draft: Preset; slot: ImageSlot; onChange(p: Preset): void }) {
  const t = useT();
  const { run, busy } = useAction();
  const ref: ImageRef = draft.images[slot] ?? { kind: "none" };
  // source chosen in the dropdown but not applied yet (waiting for a file, key or URL)
  const [pending, setPending] = useState<ImageRef["kind"] | null>(null);
  const [keyDraft, setKeyDraft] = useState(ref.kind === "asset-key" ? ref.key : "");
  const [urlDraft, setUrlDraft] = useState(ref.kind === "url" ? ref.url : "");
  const setRef = (r: ImageRef) => {
    setPending(null);
    onChange({ ...draft, images: { ...draft.images, [slot]: r } });
  };
  const keyValid = /^[a-z0-9_.-]{1,64}$/.test(keyDraft);
  const urlValid = httpsUrlSchema.safeParse(urlDraft).success;
  const kind = pending ?? ref.kind;
  const usage =
    draft.largeImageSlot === slot
      ? N_("Large Rich Presence image")
      : draft.smallImageSlot === slot
        ? N_("Small Rich Presence image")
        : N_("Preview only");
  const slotLabel = t(IMAGE_SLOT_LABELS[slot]);

  return (
    <div className="flex gap-4 rounded-lg border border-white/10 bg-white/[0.03] p-3">
      <Img preset={draft} slot={slot} className="size-20 shrink-0" />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-medium text-fg">{slotLabel}</span>
          <Badge tone={usage === N_("Preview only") ? "neutral" : "accent"}>{t(usage)}</Badge>
          {ref.kind === "local" && usage !== N_("Preview only") && <Badge tone="warn">{t("Won't be published")}</Badge>}
        </div>
        <Select
          aria-label={t("{slot} source", { slot: slotLabel })}
          value={kind}
          onChange={e => {
            const k = e.target.value as ImageRef["kind"];
            if (k === "none") setRef({ kind: "none" });
            else setPending(k === ref.kind ? null : k);
          }}
        >
          <option value="none">{t("No image (placeholder)")}</option>
          <option value="local">{t("Image file from this computer (preview only)")}</option>
          <option value="asset-key">{t("Developer Portal asset key (publishable)")}</option>
          <option value="url">{t("Public https URL (publishable)")}</option>
        </Select>
        {kind === "local" && (
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              icon={FolderOpen}
              loading={busy === "img"}
              onClick={async () => {
                const r = await run("img", () => call("assets:import"));
                if (r) setRef({ kind: "local", assetId: r.assetId });
              }}
            >
              {ref.kind === "local" ? t("Replace image…") : t("Choose image…")}
            </Button>
            <span className="text-[12px] text-faint">
              {t("PNG, JPEG, WebP or GIF, up to 8 MB. Copied into the app's data folder.")}
            </span>
          </div>
        )}
        {kind === "asset-key" && (
          <div className="flex gap-2">
            <Input
              aria-label={t("Asset key")}
              value={keyDraft}
              invalid={!!keyDraft && !keyValid}
              placeholder={t("e.g. {example}", { example: "map_ascent" })}
              onChange={e => setKeyDraft(e.target.value.toLowerCase())}
            />
            <Button
              size="sm"
              disabled={!keyValid || (ref.kind === "asset-key" && ref.key === keyDraft)}
              onClick={() => setRef({ kind: "asset-key", key: keyDraft })}
            >
              {t("Use key")}
            </Button>
          </div>
        )}
        {kind === "url" && (
          <div className="flex gap-2">
            <Input
              aria-label={t("Image URL")}
              value={urlDraft}
              invalid={!!urlDraft && !urlValid}
              placeholder="https://…"
              onChange={e => setUrlDraft(e.target.value)}
            />
            <Button
              size="sm"
              icon={Link2}
              disabled={!urlValid || (ref.kind === "url" && ref.url === urlDraft.trim())}
              onClick={() => setRef({ kind: "url", url: urlDraft.trim() })}
            >
              {t("Use URL")}
            </Button>
          </div>
        )}
        {pending && (
          <p className="text-[12px] text-faint">
            {t("Finish this step to apply the new source. The current image is kept until then.")}
          </p>
        )}
      </div>
    </div>
  );
}

function SlotSelect({
  id,
  label,
  value,
  slots,
  onChange,
  t
}: {
  id: string;
  label: string;
  value: ImageSlot | null;
  slots: ImageSlot[];
  onChange(v: ImageSlot | null): void;
  t: T;
}) {
  return (
    <Field label={label} htmlFor={id}>
      <Select id={id} value={value ?? ""} onChange={e => onChange((e.target.value || null) as ImageSlot | null)}>
        <option value="">{t("None")}</option>
        {slots.map(s => (
          <option key={s} value={s}>
            {t(IMAGE_SLOT_LABELS[s])}
          </option>
        ))}
      </Select>
    </Field>
  );
}

function ImagesTab({ draft, onChange }: EditorProps) {
  const t = useT();
  const tmpl = TEMPLATES[draft.template];
  const slots = [...new Set<ImageSlot>([...tmpl.imageSlots, ...(Object.keys(draft.images) as ImageSlot[])])];
  return (
    <div className="space-y-6">
      <Callout tone="accent" title={t("Which images can be published?")}>
        {t(
          "Discord only displays images it can fetch: an asset key you uploaded to your application in the Developer Portal, or a public https URL. Files from your computer stay in the local preview. No official game artwork is bundled; use images you have the right to use."
        )}
      </Callout>
      <div className="grid gap-4 sm:grid-cols-2">
        <SlotSelect
          id="large-slot"
          label={t("Large Rich Presence image")}
          value={draft.largeImageSlot}
          slots={slots}
          onChange={v => onChange({ ...draft, largeImageSlot: v })}
          t={t}
        />
        <SlotSelect
          id="small-slot"
          label={t("Small Rich Presence image")}
          value={draft.smallImageSlot}
          slots={slots}
          onChange={v => onChange({ ...draft, smallImageSlot: v })}
          t={t}
        />
      </div>
      <div className="space-y-3">
        {slots.map(s => (
          <ImageSlotEditor key={s} draft={draft} slot={s} onChange={onChange} />
        ))}
      </div>
    </div>
  );
}

function TimerTab({ draft, issues, onChange }: EditorProps) {
  const t = useT();
  const timer = draft.timer;
  const set = (patch: Partial<Preset["timer"]>) => onChange({ ...draft, timer: { ...timer, ...patch } });
  const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  const parse = (v: string) => {
    const m = /^(\d{1,4}):([0-5]?\d)$/.exec(v.trim());
    if (m) return Number(m[1]) * 60 + Number(m[2]);
    const n = Number(v);
    return Number.isInteger(n) && n >= 0 ? n : null;
  };
  return (
    <div className="space-y-6">
      <Field
        label={t("Timer")}
        htmlFor="timer-mode"
        hint={t("Sent to Discord as start/end timestamps. Discord counts the time itself.")}
      >
        <Select
          id="timer-mode"
          value={timer.mode}
          onChange={e => set({ mode: e.target.value as Preset["timer"]["mode"] })}
        >
          <option value="none">{t("No timer")}</option>
          <option value="elapsed">{t("Elapsed time (counts up)")}</option>
          <option value="remaining">{t("Remaining time (counts down to an end)")}</option>
        </Select>
      </Field>
      {timer.mode !== "none" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <TimeInput
            id="time-offset"
            label={t("Already elapsed at start")}
            value={timer.offsetSec}
            display={mmss}
            parse={parse}
            onChange={v => set({ offsetSec: v })}
            error={issueFor(issues, "timer.offsetSec")}
          />
          {timer.mode === "remaining" && (
            <TimeInput
              id="time-duration"
              label={t("Total duration")}
              value={timer.durationSec}
              display={mmss}
              parse={parse}
              onChange={v => set({ durationSec: v })}
              error={issueFor(issues, "timer.durationSec")}
            />
          )}
        </div>
      )}
    </div>
  );
}

function TimeInput({
  id,
  label,
  value,
  display,
  parse,
  onChange,
  error
}: {
  id: string;
  label: string;
  value: number;
  display(v: number): string;
  parse(v: string): number | null;
  onChange(v: number): void;
  error?: string;
}) {
  const t = useT();
  const [text, setText] = useState(display(value));
  const parsed = parse(text);
  return (
    <Field
      label={label}
      htmlFor={id}
      hint={t("minutes:seconds, e.g. 3:35")}
      error={parsed === null || parsed > 359999 ? t("Use minutes:seconds") : error}
    >
      <Input
        id={id}
        value={text}
        invalid={parsed === null || !!error}
        onChange={e => {
          setText(e.target.value);
          const p = parse(e.target.value);
          if (p !== null && p <= 359999) onChange(p);
        }}
      />
    </Field>
  );
}

function PublishTab({ draft, onChange }: EditorProps) {
  const t = useT();
  const p = draft.publish;
  const set = (patch: Partial<Preset["publish"]>) => onChange({ ...draft, publish: { ...p, ...patch } });
  const tmpl = TEMPLATES[draft.template];
  return (
    <div className="space-y-6">
      <Field
        label={t("Activity type")}
        htmlFor="act-type"
        hint={t("Discord's RPC accepts only these four types. Streaming isn't allowed.")}
      >
        <Select
          id="act-type"
          value={p.activityType}
          onChange={e => set({ activityType: Number(e.target.value) as Preset["publish"]["activityType"] })}
        >
          <option value={0}>{t("Playing")}</option>
          <option value={2}>{t("Listening to")}</option>
          <option value={3}>{t("Watching")}</option>
          <option value={5}>{t("Competing in")}</option>
        </Select>
      </Field>
      <Field
        label={t("Status text in member list")}
        htmlFor="status-display"
        hint={t("Documented status_display_type field: which value Discord shows next to your name.")}
      >
        <Select
          id="status-display"
          value={p.statusDisplayType ?? ""}
          onChange={e =>
            set({ statusDisplayType: e.target.value === "" ? null : (Number(e.target.value) as 0 | 1 | 2) })
          }
        >
          <option value="">{t("Discord default")}</option>
          <option value={0}>{t("Application name")}</option>
          <option value={1}>{t("State line")}</option>
          <option value={2}>{t("Details line")}</option>
        </Select>
      </Field>
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[12px] font-semibold tracking-tight text-muted">{t("Buttons (max 2)")}</span>
          <Button
            size="sm"
            icon={Plus}
            disabled={p.buttons.length >= 2}
            onClick={() => set({ buttons: [...p.buttons, { label: t("Learn more"), url: "https://" }] })}
          >
            {t("Add button")}
          </Button>
        </div>
        <div className="space-y-2">
          {p.buttons.map((b, i) => {
            const urlOk = httpsUrlSchema.safeParse(b.url).success;
            return (
              <div key={i} className="grid grid-cols-[180px_1fr_auto] gap-2">
                <Input
                  aria-label={t("Button label")}
                  value={b.label}
                  maxLength={32}
                  invalid={!b.label.trim()}
                  onChange={e =>
                    set({ buttons: p.buttons.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })
                  }
                />
                <Input
                  aria-label={t("Button URL")}
                  value={b.url}
                  maxLength={512}
                  invalid={!urlOk}
                  onChange={e =>
                    set({ buttons: p.buttons.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })
                  }
                />
                <IconButton
                  label={t("Remove button")}
                  icon={X}
                  onClick={() => set({ buttons: p.buttons.filter((_, j) => j !== i) })}
                />
              </div>
            );
          })}
          {!p.buttons.length && (
            <p className="text-[12px] text-faint">
              {t(
                "No buttons. Buttons are documented on the activity object but not in the RPC reference, so Discord's response decides whether they're accepted."
              )}
            </p>
          )}
        </div>
      </div>
      <div className="space-y-2">
        {tmpl.publishNotes.map(n => (
          <Callout key={n} tone="info">
            {t(n)}
          </Callout>
        ))}
      </div>
    </div>
  );
}

function StyleTab({ draft, onChange }: EditorProps) {
  const t = useT();
  return (
    <div className="space-y-6">
      <Callout tone="info">
        {t("Colors and layout only affect the Studio preview. Discord draws its own card.")}
      </Callout>
      <Field label={t("Accent color")} htmlFor="accent">
        <div className="flex items-center gap-3">
          <input
            id="accent"
            type="color"
            value={draft.style.accent}
            onChange={e => onChange({ ...draft, style: { ...draft.style, accent: e.target.value } })}
            className="h-9 w-14 cursor-pointer rounded-lg border border-white/10 bg-white/[0.04] p-1"
          />
          <div className="flex gap-1.5">
            {["#8b5cf6", "#a855f7", "#d946ef", "#6366f1", "#ff4655", "#1db954", "#9146ff", "#ff0033"].map(c => (
              <button
                key={c}
                type="button"
                aria-label={t("Use color {color}", { color: c })}
                onClick={() => onChange({ ...draft, style: { ...draft.style, accent: c } })}
                className={cx(
                  "size-6 rounded-full border-2",
                  draft.style.accent === c ? "border-white" : "border-transparent"
                )}
                style={{ background: c }}
              />
            ))}
          </div>
        </div>
      </Field>
      <Field label={t("Layout")} htmlFor="layout">
        <Select
          id="layout"
          value={draft.style.layout}
          onChange={e =>
            onChange({ ...draft, style: { ...draft.style, layout: e.target.value as Preset["style"]["layout"] } })
          }
        >
          <option value="detailed">{t("Detailed")}</option>
          <option value="compact">{t("Compact")}</option>
          <option value="banner">{t("Banner (uses the background image)")}</option>
        </Select>
      </Field>
    </div>
  );
}

const TABS: { id: Tab; label: string; prefixes: string[] }[] = [
  { id: "content", label: N_("Content"), prefixes: ["fields", "name", "customFields"] },
  { id: "text", label: N_("Text"), prefixes: [] },
  { id: "images", label: N_("Images"), prefixes: [] },
  { id: "timer", label: N_("Timer"), prefixes: ["timer"] },
  { id: "publish", label: N_("Publish"), prefixes: ["publish"] },
  { id: "style", label: N_("Style"), prefixes: [] }
];

export function Editor(props: EditorProps) {
  const t = useT();
  const [tab, setTab] = useState<Tab>("content");
  const tabs = TABS.map(({ id, label, prefixes }) => {
    const n = props.issues.filter(i => prefixes.some(p => i.path.startsWith(p))).length;
    return {
      id,
      label: t(label),
      badge: n ? (
        <span className="size-1.5 rounded-full bg-bad" aria-label={t(n > 1 ? "{n} issues" : "{n} issue", { n })} />
      ) : undefined
    };
  });
  const Body = {
    content: ContentTab,
    text: TextTab,
    images: ImagesTab,
    timer: TimerTab,
    publish: PublishTab,
    style: StyleTab
  }[tab];
  return (
    <div>
      <Tabs<Tab> label={t("Editor sections")} tabs={tabs} value={tab} onChange={setTab} />
      <div className="mt-5">
        <Body {...props} />
      </div>
    </div>
  );
}
