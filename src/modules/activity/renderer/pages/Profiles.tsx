import { Check, Copy, Download, Pencil, Plus, RotateCcw, Trash2, Upload, UserRound, X } from "lucide-react";
import { useState } from "react";

import type { Profile } from "@activity-shared/schemas";

import { Field, Input, Switch } from "../components/ui/form";
import { Dialog, Menu } from "../components/ui/overlay";
import { Badge, Button, Callout, Card, CardHeader, ModeBadge, PageHeader } from "../components/ui/primitives";
import { cx, formatRelative } from "../lib/format";
import { profileName } from "../lib/labels";
import { call, useAction, useApp, useLocale, useNow, useSnapshot, useT } from "../lib/store";
import { N_ } from "@activity-shared/i18n";

function NameDialog({
  open,
  title,
  initial,
  onClose,
  onSubmit
}: {
  open: boolean;
  title: string;
  initial: string;
  onClose(): void;
  onSubmit(name: string): Promise<unknown>;
}) {
  const t = useT();
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={!name.trim()}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              const r = await onSubmit(name.trim());
              setBusy(false);
              if (r !== undefined) onClose();
            }}
          >
            {t("Save")}
          </Button>
        </>
      }
    >
      <Field label={t("Profile name")} htmlFor="profile-name">
        <Input
          id="profile-name"
          value={name}
          maxLength={40}
          autoFocus
          onChange={e => setName(e.target.value)}
          onKeyDown={e =>
            e.key === "Enter" && name.trim() && void onSubmit(name.trim()).then(r => r !== undefined && onClose())
          }
        />
      </Field>
    </Dialog>
  );
}

function CategoryEditor({ profile }: { profile: Profile }) {
  const t = useT();
  const { run } = useAction();
  const [draft, setDraft] = useState("");
  const save = (categories: string[]) => run("cats", () => call("profile:update", { id: profile.id, categories }));
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {profile.categories.map(c => (
          <span
            key={c}
            className="inline-flex items-center gap-1 rounded-md border border-info/25 bg-info/10 px-2 py-0.5 text-[12px] text-info"
          >
            {c}
            <button
              type="button"
              aria-label={t("Delete category {name}", { name: c })}
              onClick={() => save(profile.categories.filter(x => x !== c))}
              className="opacity-70 hover:opacity-100"
            >
              <X className="size-3" />
            </button>
          </span>
        ))}
        {!profile.categories.length && <span className="text-[12px] text-faint">{t("No categories")}</span>}
      </div>
      <div className="flex gap-2">
        <Input
          value={draft}
          maxLength={32}
          placeholder={t("New category")}
          aria-label={t("New category")}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter" && draft.trim()) {
              void save([...profile.categories, draft.trim()]);
              setDraft("");
            }
          }}
        />
        <Button
          size="sm"
          disabled={!draft.trim() || profile.categories.length >= 50}
          onClick={() => {
            void save([...profile.categories, draft.trim()]);
            setDraft("");
          }}
        >
          {t("Add")}
        </Button>
      </div>
      <p className="text-[12px] text-faint">{t("Deleting a category removes it from the entries that use it.")}</p>
    </div>
  );
}

const DASHBOARD_TOGGLES = [
  ["showFavorites", N_("Favorites"), N_("List favorite entries on the dashboard.")],
  ["showRecentHistory", N_("Recent history"), N_("Show recent simulations and publications.")],
  ["showDiagnosticsSummary", N_("Recent warnings"), N_("Show warnings and errors from this session.")],
  ["showStudioShortcut", N_("Studio shortcut"), N_("Show the Activity Studio card.")]
] as const;

export function ProfilesPage() {
  const now = useNow(30000);
  const s = useSnapshot();
  const t = useT();
  const locale = useLocale();
  const { confirm, toast } = useApp();
  const { run, busy } = useAction();
  const [editing, setEditing] = useState<string>(s.profiles.activeProfileId);
  const [dialog, setDialog] = useState<{ mode: "create" } | { mode: "rename"; profile: Profile } | null>(null);
  const selected = s.profiles.profiles.find(p => p.id === editing) ?? s.profiles.profiles[0]!;

  const fileOp = async (key: string, fn: () => Promise<{ completed: boolean; message: string }>) => {
    const r = await run(key, fn);
    if (r) toast(r.completed ? "success" : "info", r.message);
  };

  return (
    <>
      <PageHeader
        title={t("Profiles")}
        description={t(
          "Profiles bundle this app's local preferences: favorites, hidden entries, labels, categories, dashboard layout and notifications. Switching a profile doesn't change anything on Discord."
        )}
        actions={
          <>
            <Button
              icon={Upload}
              loading={busy === "import"}
              onClick={() => fileOp("import", () => call("profile:import"))}
            >
              {t("Import")}
            </Button>
            <Button variant="primary" icon={Plus} onClick={() => setDialog({ mode: "create" })}>
              {t("New profile")}
            </Button>
          </>
        }
      />

      <div className="grid gap-8 xl:grid-cols-[360px_minmax(0,1fr)]">
        <ul className="space-y-2" aria-label={t("Profiles")}>
          {s.profiles.profiles.map(p => {
            const active = p.id === s.profiles.activeProfileId;
            const name = profileName(p, t);
            return (
              <li key={p.id}>
                <div
                  className={cx(
                    "flex items-center gap-3 rounded-xl border px-4 py-3 transition-colors",
                    editing === p.id
                      ? "border-accent/40 bg-accent-soft"
                      : "border-white/10 bg-surface/70 hover:border-white/15"
                  )}
                >
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    onClick={() => setEditing(p.id)}
                    aria-pressed={editing === p.id}
                  >
                    <div
                      className={cx(
                        "flex size-9 shrink-0 items-center justify-center rounded-lg",
                        active ? "bg-accent-strong text-white" : "bg-white/[0.04] text-faint"
                      )}
                    >
                      <UserRound className="size-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 font-medium text-fg">
                        <span className="truncate">{name}</span>
                        {active && <Badge tone="accent">{t("Active")}</Badge>}
                        {p.builtIn && <Badge>{t("Built-in")}</Badge>}
                      </div>
                      <div className="text-[12px] text-faint">
                        {t("{favorites} favorites · {hidden} hidden · edited {when}", {
                          favorites: p.favorites.length,
                          hidden: p.hidden.length,
                          when: formatRelative(p.updatedAt, now, t, locale)
                        })}
                      </div>
                    </div>
                  </button>
                  {!active && (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={Check}
                      onClick={() =>
                        run("switch", () => call("profile:switch", { id: p.id }), t("Switched to “{name}”", { name }))
                      }
                    >
                      {t("Use")}
                    </Button>
                  )}
                  <Menu
                    label={t("Actions for {name}", { name })}
                    items={[
                      { label: t("Rename"), icon: Pencil, onSelect: () => setDialog({ mode: "rename", profile: p }) },
                      {
                        label: t("Duplicate"),
                        icon: Copy,
                        onSelect: () =>
                          void run("dup", () => call("profile:duplicate", { id: p.id }), t("Profile duplicated"))
                      },
                      {
                        label: t("Export…"),
                        icon: Download,
                        onSelect: () => void fileOp("export", () => call("profile:export", { id: p.id }))
                      },
                      {
                        label: t("Reset to defaults"),
                        icon: RotateCcw,
                        onSelect: async () => {
                          if (
                            await confirm({
                              title: t("Reset “{name}”?", { name }),
                              body: t("All preferences in this profile return to their defaults. The name is kept."),
                              confirmLabel: t("Reset"),
                              danger: true
                            })
                          )
                            void run("reset", () => call("profile:reset", { id: p.id }), t("Profile reset"));
                        }
                      },
                      {
                        label: t("Delete"),
                        icon: Trash2,
                        danger: true,
                        disabled: !!p.builtIn,
                        hint: p.builtIn ? t("Built-in profiles can be reset but not deleted") : undefined,
                        onSelect: async () => {
                          if (
                            await confirm({
                              title: t("Delete “{name}”?", { name }),
                              body: active
                                ? t("This is the active profile. The Gaming profile will become active.")
                                : t("This profile and its preferences will be deleted."),
                              confirmLabel: t("Delete"),
                              danger: true
                            })
                          ) {
                            const r = await run(
                              "del",
                              () => call("profile:delete", { id: p.id }),
                              t("Profile deleted")
                            );
                            if (r) setEditing(r.activeProfileId);
                          }
                        }
                      }
                    ]}
                  />
                </div>
              </li>
            );
          })}
        </ul>

        <Card>
          <CardHeader
            title={t("Edit “{name}”", { name: profileName(selected, t) })}
            description={
              selected.id === s.profiles.activeProfileId
                ? t("This is the active profile.")
                : t("Changes apply when this profile is active.")
            }
            actions={<ModeBadge kind="local" />}
          />
          <div className="grid gap-x-8 px-6 py-2.5 lg:grid-cols-2">
            <div>
              <h4 className="pt-3 text-[12px] font-semibold tracking-tight text-muted">{t("Dashboard")}</h4>
              <div className="divide-y divide-white/[0.055]">
                {DASHBOARD_TOGGLES.map(([key, label, desc]) => (
                  <Switch
                    key={key}
                    label={t(label)}
                    description={t(desc)}
                    checked={selected.dashboard[key]}
                    onChange={v => run(key, () => call("profile:update", { id: selected.id, dashboard: { [key]: v } }))}
                  />
                ))}
              </div>
            </div>
            <div>
              <h4 className="pt-3 text-[12px] font-semibold tracking-tight text-muted">
                {t("Notifications")}
              </h4>
              {!s.settings.notifications && (
                <div className="mt-2">
                  <Callout tone="info">
                    {t(
                      "Desktop notifications are turned off in Settings, so these choices won't show anything until you enable them."
                    )}
                  </Callout>
                </div>
              )}
              <div className="divide-y divide-white/[0.055]">
                <Switch
                  label={t("When publishing fails")}
                  description={t("Notify when Discord rejects a Studio publication.")}
                  checked={selected.notificationPrefs.onPublishFailure}
                  onChange={v =>
                    run("n1", () =>
                      call("profile:update", { id: selected.id, notificationPrefs: { onPublishFailure: v } })
                    )
                  }
                />
                <Switch
                  label={t("When Discord disconnects")}
                  description={t("Notify when the RPC connection closes unexpectedly.")}
                  checked={selected.notificationPrefs.onDiscordDisconnect}
                  onChange={v =>
                    run("n2", () =>
                      call("profile:update", { id: selected.id, notificationPrefs: { onDiscordDisconnect: v } })
                    )
                  }
                />
              </div>
              <h4 className="pt-5 pb-2 text-[12px] font-semibold tracking-tight text-muted">
                {t("Categories")}
              </h4>
              <CategoryEditor profile={selected} />
            </div>
          </div>
          <div className="mt-4 border-t border-white/[0.055] px-6 py-4 text-[12px] text-faint">
            {t(
              "Exports contain this profile's preferences and the names and IDs of the entries they refer to. They don't contain any secrets."
            )}
          </div>
        </Card>
      </div>

      {dialog && (
        <NameDialog
          open
          title={dialog.mode === "create" ? t("New profile") : t("Rename profile")}
          initial={dialog.mode === "rename" ? profileName(dialog.profile, t) : ""}
          onClose={() => setDialog(null)}
          onSubmit={name =>
            dialog.mode === "create"
              ? run("create", () => call("profile:create", { name }), t("Created “{name}”", { name })).then(r => {
                  if (r) setEditing(r.profiles[r.profiles.length - 1]!.id);
                  return r;
                })
              : run("rename", () => call("profile:rename", { id: dialog.profile.id, name }), t("Profile renamed"))
          }
        />
      )}
    </>
  );
}
