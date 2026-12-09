import { readFile, stat, writeFile } from "node:fs/promises";

import { BrowserWindow, dialog, ipcMain, shell, type IpcMainInvokeEvent, type WebFrameMain } from "electron";

import {
  EXTERNAL_LINKS,
  IPC,
  type AppSnapshot,
  type FileOpResult,
  type IpcChannel,
  type IpcOutputs,
  type IpcResult
} from "@activity-shared/ipc";

import type { DiscordService } from "./integration/discordService";
import { en, LocalizedError, type T } from "@activity-shared/i18n";

import type { RotationStatus } from "@activity-shared/status";
import { type AssetStore } from "./services/assets";
import { UserError, type AppState } from "./services/appState";
import { buildReport, reportToText, runDiagnostics } from "./services/diagnostics";
import type { AppInfo } from "@activity-shared/status";

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

export interface HandlerContext {
  state: AppState;
  discord: DiscordService;
  assets: AssetStore;
  info: () => AppInfo;
  snapshot: () => AppSnapshot;
  isTrustedFrame: (frame: WebFrameMain | null) => boolean;
  /** the main window, for the custom title bar buttons */
  getWindow: () => BrowserWindow | null;
  deleteAllData: () => Promise<void>;
  /** automatic presence rotation across several presets */
  rotation: {
    start(opts: { presetIds: string[]; intervalSeconds: number }): RotationStatus;
    stop(): RotationStatus;
  };
}

type Handler<C extends IpcChannel> = (
  input: unknown,
  event: IpcMainInvokeEvent
) => Promise<IpcOutputs[C]> | IpcOutputs[C];

/** Errors that are safe and useful to show to the user verbatim. */
const isUserFacing = (e: unknown): e is LocalizedError => e instanceof LocalizedError;

/** Translator for the current UI language; set when handlers are registered. */
let tr: T = en;

function windowFor(event: IpcMainInvokeEvent) {
  return BrowserWindow.fromWebContents(event.sender) ?? undefined;
}

async function saveJson(
  event: IpcMainInvokeEvent,
  defaultName: string,
  data: unknown,
  text?: string
): Promise<FileOpResult> {
  const win = windowFor(event);
  const opts = {
    defaultPath: defaultName,
    filters: text ? [{ name: tr("Text"), extensions: ["txt"] }] : [{ name: "JSON", extensions: ["json"] }]
  };
  const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
  if (res.canceled || !res.filePath) return { completed: false, message: tr("Export cancelled.") };
  await writeFile(res.filePath, text ?? JSON.stringify(data, null, 2), "utf8");
  return { completed: true, message: tr("Saved to {file}.", { file: res.filePath.split(/[\\/]/).pop() ?? "" }) };
}

async function openJson(event: IpcMainInvokeEvent, title: string): Promise<unknown | undefined> {
  const win = windowFor(event);
  const opts = {
    title: tr(title),
    properties: ["openFile" as const],
    filters: [{ name: "JSON", extensions: ["json"] }]
  };
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  const path = res.filePaths[0];
  if (res.canceled || !path) return undefined;
  const info = await stat(path);
  if (info.size > MAX_IMPORT_BYTES) throw new UserError("The file is larger than 2 MB");
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    throw new UserError("The file is not valid JSON");
  }
}

export function registerIpcHandlers(ctx: HandlerContext) {
  const { state, discord, assets } = ctx;
  tr = (key, vars) => state.t(key, vars);

  const handlers: { [C in IpcChannel]: Handler<C> } = {
    "state:get": () => ctx.snapshot(),

    "settings:update": input => state.updateSettings(IPC["settings:update"].parse(input)),
    "settings:export": (_i, ev) => saveJson(ev, "activity-manager-settings.json", state.exportSettings()),
    "settings:import": async (_i, ev) => {
      const raw = await openJson(ev, "Import settings");
      if (raw === undefined) return { completed: false, message: tr("Import cancelled.") };
      await state.importSettings(raw);
      return { completed: true, message: tr("Settings imported.") };
    },
    "settings:reset": () => state.resetSettings(),

    "catalog:add": input => state.addEntry(IPC["catalog:add"].parse(input)),
    "catalog:update": input => {
      const { id, patch } = IPC["catalog:update"].parse(input);
      return state.updateEntry(id, patch);
    },
    "catalog:remove": input => state.removeEntry(IPC["catalog:remove"].parse(input).id),
    "catalog:clearHistory": () => state.clearHistory(),

    "profile:create": input => state.createProfile(IPC["profile:create"].parse(input).name),
    "profile:rename": input => {
      const { id, name } = IPC["profile:rename"].parse(input);
      return state.renameProfile(id, name);
    },
    "profile:duplicate": input => state.duplicateProfile(IPC["profile:duplicate"].parse(input).id),
    "profile:switch": input => state.switchProfile(IPC["profile:switch"].parse(input).id),
    "profile:update": input => {
      const { id, ...patch } = IPC["profile:update"].parse(input);
      return state.updateProfile(id, patch);
    },
    "profile:entryPrefs": input => {
      const { entryId, ...prefs } = IPC["profile:entryPrefs"].parse(input);
      return state.setEntryPrefs(entryId, prefs);
    },
    "profile:resetEntry": input => state.resetEntryPrefs(IPC["profile:resetEntry"].parse(input).entryId),
    "profile:reset": input => state.resetProfile(IPC["profile:reset"].parse(input).id),
    "profile:delete": input => state.deleteProfile(IPC["profile:delete"].parse(input).id),
    "profile:export": (input, ev) => {
      const { id } = IPC["profile:export"].parse(input);
      const data = state.exportProfile(id);
      return saveJson(ev, `profile-${data.profile.name.replace(/[^\w-]+/g, "_")}.json`, data);
    },
    "profile:import": async (_i, ev) => {
      const raw = await openJson(ev, "Import profile");
      if (raw === undefined) return { completed: false, message: tr("Import cancelled.") };
      const p = await state.importProfile(raw);
      return { completed: true, message: tr('Imported profile "{name}".', { name: p.name }) };
    },

    "presets:create": input => {
      const { template, name } = IPC["presets:create"].parse(input);
      return state.createPreset(template, name);
    },
    "presets:save": input => {
      const preset = IPC["presets:save"].parse(input);
      for (const ref of Object.values(preset.images))
        if (ref?.kind === "local" && !assets.exists(ref.assetId))
          throw new UserError("A referenced image file is missing");
      return state.savePreset(preset);
    },
    "presets:duplicate": input => state.duplicatePreset(IPC["presets:duplicate"].parse(input).id),
    "presets:delete": async input => {
      await state.deletePreset(IPC["presets:delete"].parse(input).id);
      await assets.collectGarbage(state.referencedAssets());
    },
    "presets:export": async (input, ev) => {
      const { ids } = IPC["presets:export"].parse(input);
      const { data, strippedImages } = state.exportPresets(ids);
      const res = await saveJson(
        ev,
        ids.length === 1 ? `preset-${data.presets[0]!.name.replace(/[^\w-]+/g, "_")}.json` : "activity-presets.json",
        data
      );
      if (res.completed && strippedImages)
        res.message +=
          " " +
          tr(
            strippedImages === 1 ? "{count} local image was not included." : "{count} local images were not included.",
            { count: strippedImages }
          );
      return res;
    },
    "presets:import": async (_i, ev) => {
      const raw = await openJson(ev, "Import presets");
      if (raw === undefined) return { completed: false, message: tr("Import cancelled.") };
      const n = await state.importPresets(raw, id => assets.exists(id));
      return {
        completed: true,
        message: tr(n === 1 ? "Imported {count} preset." : "Imported {count} presets.", { count: n })
      };
    },
    "presets:updateLists": async input => {
      await state.updateLists(IPC["presets:updateLists"].parse(input));
      return state.presets.lists;
    },
    "assets:import": async (_i, ev) => {
      const win = windowFor(ev);
      const opts = {
        title: tr("Choose an image"),
        properties: ["openFile" as const],
        filters: [{ name: tr("Images"), extensions: ["png", "jpg", "jpeg", "webp", "gif"] }]
      };
      const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      const path = res.filePaths[0];
      if (res.canceled || !path) return null;
      return { assetId: await assets.importFile(path) };
    },

    "simulation:start": input => state.startSimulation(IPC["simulation:start"].parse(input).presetId),
    "simulation:stop": () => state.stopSimulation(),

    "rotation:start": input => ctx.rotation.start(IPC["rotation:start"].parse(input)),
    "rotation:stop": () => ctx.rotation.stop(),

    "discord:refresh": () => discord.refresh(),
    "discord:probe": () => discord.probe(),
    "discord:connect": () => discord.connect(),
    "discord:disconnect": () => discord.disconnect(),
    "discord:publish": input => discord.publish(IPC["discord:publish"].parse(input).presetId),
    "discord:clear": () => discord.clear(),

    "diagnostics:run": async () => {
      await discord.refresh();
      if (discord.status.pipe.present === "yes") await discord.probe();
      return runDiagnostics(state, discord.status, ctx.info());
    },
    "diagnostics:export": async (input, ev) => {
      const { format } = IPC["diagnostics:export"].parse(input);
      const results = await runDiagnostics(state, discord.status, ctx.info());
      const report = buildReport(results, discord.status, state, ctx.info());
      const stamp = new Date().toISOString().slice(0, 10);
      return format === "json"
        ? saveJson(ev, `activity-manager-diagnostics-${stamp}.json`, report)
        : saveJson(ev, `activity-manager-diagnostics-${stamp}.txt`, null, reportToText(report, state.t));
    },

    "data:openFolder": async () => {
      const err = await shell.openPath(state.dataDir);
      if (err) throw new UserError("{error}", { error: err });
    },
    "data:deleteAll": async () => {
      await ctx.deleteAllData();
      return { completed: true, message: tr("All local data was deleted and defaults restored.") };
    },
    "window:minimize": () => {
      ctx.getWindow()?.minimize();
    },
    "window:toggleMaximize": () => {
      const w = ctx.getWindow();
      if (w) {
        if (w.isMaximized()) w.unmaximize();
        else w.maximize();
      }
    },
    // goes through the normal close path, so "minimize to tray" still applies
    "window:close": () => {
      ctx.getWindow()?.close();
    },
    "app:openExternal": async input => {
      const { target } = IPC["app:openExternal"].parse(input);
      await shell.openExternal(EXTERNAL_LINKS[target]);
    }
  };

  for (const channel of Object.keys(handlers) as IpcChannel[]) {
    // Namespaced so the activity module's generic channel names (state:get,
    // settings:update, …) never collide with other suite modules on ipcMain.
    ipcMain.handle(`dam:${channel}`, async (event, input): Promise<IpcResult<unknown>> => {
      if (!ctx.isTrustedFrame(event.senderFrame)) {
        state.log("warning", "ipc", "Rejected {channel} from an untrusted frame.", { channel });
        return { ok: false, error: tr("Request rejected.") };
      }
      try {
        return { ok: true, data: await (handlers[channel] as Handler<IpcChannel>)(input, event) };
      } catch (e) {
        if (isUserFacing(e)) return { ok: false, error: tr(e.key, e.vars) };
        if (e && typeof e === "object" && "issues" in e) return { ok: false, error: tr("Invalid input.") };
        state.log("error", "ipc", "{channel}: {error}", { channel, error: (e as Error)?.message ?? String(e) });
        return { ok: false, error: tr("Something went wrong. Details were added to Diagnostics → Recent events.") };
      }
    });
  }
}
