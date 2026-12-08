import {
  Database,
  Download,
  FolderOpen,
  Info,
  Languages,
  Palette,
  Power,
  RotateCcw,
  Trash2,
  Upload
} from "lucide-react";

import { LANGUAGE_NAMES, LANGUAGES, type Lang } from "@activity-shared/i18n";
import type { Settings } from "@activity-shared/schemas";

import { Field, Select, Switch } from "../components/ui/form";
import { Badge, Button, Card, CardHeader, KV, PageHeader } from "../components/ui/primitives";
import { cx } from "../lib/format";
import { call, useAction, useApp, useSnapshot, useT } from "../lib/store";
import { N_ } from "@activity-shared/i18n";

const ACCENTS: { id: Settings["accent"]; label: string; color: string }[] = [
  { id: "violet", label: N_("Violet"), color: "#8b5cf6" },
  { id: "purple", label: N_("Purple"), color: "#a855f7" },
  { id: "indigo", label: N_("Indigo"), color: "#6366f1" },
  { id: "fuchsia", label: N_("Fuchsia"), color: "#d946ef" },
  { id: "sakura", label: N_("Sakura"), color: "#f472b6" },
  { id: "crimson", label: N_("Crimson"), color: "#f43f5e" },
  { id: "blood", label: N_("Blood"), color: "#d10a2b" }
];

export function SettingsPage() {
  const s = useSnapshot();
  const t = useT();
  const { confirm, toast } = useApp();
  const { run, busy } = useAction();
  const st = s.settings;
  const update = (patch: Partial<Settings>, msg?: string) => run("upd", () => call("settings:update", patch), msg);
  const fileOp = async (key: string, fn: () => Promise<{ completed: boolean; message: string }>) => {
    const r = await run(key, fn);
    if (r) toast(r.completed ? "success" : "info", r.message);
  };

  return (
    <>
      <PageHeader
        title={t("Settings")}
        description={t("Every option here takes effect immediately and is saved on this computer.")}
      />

      <div className="grid gap-8 lg:grid-cols-2">
        <Card>
          <CardHeader icon={Palette} title={t("Appearance")} />
          <div className="space-y-5 px-6 py-5">
            <Field label={t("Language")} htmlFor="lang" badge={<Languages className="size-3.5 text-faint" />}>
              <Select id="lang" value={st.language} onChange={e => update({ language: e.target.value as Lang })}>
                {LANGUAGES.map(l => (
                  <option key={l} value={l}>
                    {LANGUAGE_NAMES[l]}
                  </option>
                ))}
              </Select>
            </Field>
            <p className="text-[12px] text-faint">{t("Theme and accent color are set in the Suite settings.")}</p>
            <Switch
              label={t("Load remote image previews")}
              description={t(
                "Lets previews show images from https URLs you typed into presets. Off by default so the app makes no network requests."
              )}
              checked={st.remoteImagePreviews}
              onChange={v => update({ remoteImagePreviews: v })}
            />
          </div>
        </Card>

        <Card>
          <CardHeader icon={Power} title={t("Startup & window")} />
          <div className="divide-y divide-white/[0.055] px-5">
            <Switch
              label={t("Start with Windows")}
              description={
                s.info.loginItemSupported
                  ? t("Launch the app (minimized) when you sign in to Windows.")
                  : t("Available in the installed app only. Development builds can't register a login item.")
              }
              checked={st.startWithWindows}
              disabled={!s.info.loginItemSupported}
              onChange={v => update({ startWithWindows: v })}
            />
            <Switch
              label={t("Start minimized")}
              description={t("Open minimized (or in the tray if enabled) instead of showing the window.")}
              checked={st.startMinimized}
              onChange={v => update({ startMinimized: v })}
            />
            <Switch
              label={t("Minimize to system tray")}
              description={t("Minimizing or closing the window keeps the app in the tray. Quit from the tray menu.")}
              checked={st.minimizeToTray}
              onChange={v => update({ minimizeToTray: v })}
            />
            <Switch
              label={t("Desktop notifications")}
              description={t(
                "Windows notifications for the events chosen in your profile, such as failed publications."
              )}
              checked={st.notifications}
              onChange={v => update({ notifications: v })}
            />
          </div>
        </Card>

        <Card>
          <CardHeader icon={Database} title={t("Activity history & local data")} />
          <div className="space-y-2 px-6 py-2.5">
            <Switch
              label={t("Record history")}
              description={t("Keep a local record of simulations and publications.")}
              checked={st.historyEnabled}
              onChange={v => update({ historyEnabled: v })}
            />
            <Field label={t("Keep at most")} htmlFor="hist-limit">
              <Select
                id="hist-limit"
                value={st.historyLimit}
                onChange={e => update({ historyLimit: Number(e.target.value) })}
              >
                {[50, 200, 500, 1000, 5000].map(n => (
                  <option key={n} value={n}>
                    {t("{count} records", { count: n })}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex flex-wrap gap-2 py-3">
              <Button icon={FolderOpen} onClick={() => run("open", () => call("data:openFolder"))}>
                {t("Open data folder")}
              </Button>
              <Button
                variant="danger"
                icon={Trash2}
                loading={busy === "wipe"}
                onClick={async () => {
                  if (
                    await confirm({
                      title: t("Delete all local data?"),
                      body: t(
                        "Settings, catalogue, history, profiles, presets and imported images are deleted and defaults restored. This can't be undone. Discord is not affected."
                      ),
                      confirmLabel: t("Delete everything"),
                      danger: true
                    })
                  )
                    void fileOp("wipe", () => call("data:deleteAll"));
                }}
              >
                {t("Delete all local data")}
              </Button>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader
            icon={Download}
            title={t("Backup")}
            description={t("Settings files never contain passwords or tokens. The app doesn't store any.")}
          />
          <div className="flex flex-wrap gap-2 px-6 py-5">
            <Button
              icon={Download}
              loading={busy === "exp"}
              onClick={() => fileOp("exp", () => call("settings:export"))}
            >
              {t("Export settings")}
            </Button>
            <Button icon={Upload} loading={busy === "imp"} onClick={() => fileOp("imp", () => call("settings:import"))}>
              {t("Import settings")}
            </Button>
            <Button
              variant="danger"
              icon={RotateCcw}
              onClick={async () => {
                if (
                  await confirm({
                    title: t("Reset settings?"),
                    body: t(
                      "All settings on this page except the language return to their defaults, and the saved application ID is removed. Profiles, presets and the catalogue are kept."
                    ),
                    confirmLabel: t("Reset settings"),
                    danger: true
                  })
                )
                  void run("reset", () => call("settings:reset"), t("Settings reset"));
              }}
            >
              {t("Reset settings")}
            </Button>
          </div>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader
            icon={Info}
            title={t("About")}
            actions={
              <Badge tone={s.info.packaged ? "ok" : "warn"}>
                {s.info.packaged ? t("Installed build") : t("Development build")}
              </Badge>
            }
          />
          <dl className="grid gap-x-10 px-6 py-2.5 md:grid-cols-2">
            <KV label={t("Version")}>{s.info.version}</KV>
            <KV label="Electron">{s.info.electron}</KV>
            <KV label="Chromium">{s.info.chrome}</KV>
            <KV label="Node.js">{s.info.node}</KV>
            <KV label={t("Platform")}>
              {s.info.platform} / {s.info.arch}
            </KV>
            <KV label={t("Data folder")} mono>
              {s.info.dataPath}
            </KV>
          </dl>
        </Card>
      </div>
    </>
  );
}
