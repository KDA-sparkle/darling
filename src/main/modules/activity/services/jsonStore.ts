import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { open, rename, rm } from "node:fs/promises";
import { join } from "node:path";

import type { ZodType } from "zod";

import { interpolate, type Vars } from "@activity-shared/i18n";
import type { StorageHealth } from "@activity-shared/status";

export type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

export interface JsonStoreOptions<T> {
  dir: string;
  file: string;
  schema: ZodType<T>;
  defaults: () => T;
  currentVersion: number;
  /** migrations[n] upgrades a file at schemaVersion n to n + 1 */
  migrations?: Record<number, Migration>;
  onHealth?(h: StorageHealth): void;
}

/** Runs migrations from the file's version up to `target`. Files without a version are treated as version 0. */
export function migrate(
  raw: unknown,
  target: number,
  migrations: Record<number, Migration>
): { data: unknown; migrated: boolean } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { data: raw, migrated: false };
  let obj = raw as Record<string, unknown>;
  let version = typeof obj.schemaVersion === "number" ? obj.schemaVersion : 0;
  if (version > target) throw new Error(`File was written by a newer version of the app (schema ${version})`);
  let migrated = false;
  while (version < target) {
    const step = migrations[version];
    if (!step) throw new Error(`No migration from schema version ${version}`);
    obj = { ...step(obj), schemaVersion: version + 1 };
    version++;
    migrated = true;
  }
  return { data: obj, migrated };
}

/**
 * JSON file persisted atomically: write to a temp file, flush, then rename over the original.
 * Invalid or corrupted files are moved aside (never deleted) and replaced with defaults.
 */
export class JsonStore<T> {
  readonly path: string;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly opts: JsonStoreOptions<T>) {
    this.path = join(opts.dir, opts.file);
  }

  private health(state: StorageHealth["state"], key: string, vars?: Vars) {
    this.opts.onHealth?.({ file: this.opts.file, state, detail: interpolate(key, vars), key, vars, at: Date.now() });
  }

  load(): T {
    mkdirSync(this.opts.dir, { recursive: true });
    if (!existsSync(this.path)) {
      this.health("created", "File did not exist; defaults were used.");
      return this.opts.defaults();
    }

    let text: string;
    try {
      text = readFileSync(this.path, "utf8");
    } catch (e) {
      this.health("write-error", "Could not read file: {error}", { error: (e as Error).message });
      return this.opts.defaults();
    }

    try {
      const { data, migrated } = migrate(JSON.parse(text), this.opts.currentVersion, this.opts.migrations ?? {});
      const parsed = this.opts.schema.safeParse(data);
      if (!parsed.success)
        throw new Error(
          parsed.error.issues
            .slice(0, 3)
            .map(i => `${i.path.join(".") || "(root)"}: ${i.message}`)
            .join("; ")
        );
      if (migrated) {
        this.health("migrated", "Upgraded to schema version {version}.", { version: this.opts.currentVersion });
        void this.save(parsed.data);
      } else {
        this.health("ok", "Loaded and validated.");
      }
      return parsed.data;
    } catch (e) {
      const backup = this.path.replace(/\.json$/, `.corrupt-${Date.now()}.json`);
      try {
        renameSync(this.path, backup);
      } catch {
        /* keep going with defaults even if the backup fails */
      }
      this.health("recovered", "File was invalid ({error}). It was kept as {backup} and defaults were used.", {
        error: (e as Error).message,
        backup: backup.split(/[\\/]/).pop() ?? backup
      });
      return this.opts.defaults();
    }
  }

  /** Serialized so concurrent saves can't interleave. Validates before writing. */
  save(data: T): Promise<void> {
    const run = async () => {
      const valid = this.opts.schema.parse(data);
      const tmp = `${this.path}.${randomBytes(4).toString("hex")}.tmp`;
      const handle = await open(tmp, "w");
      try {
        await handle.writeFile(JSON.stringify(valid, null, 2), "utf8");
        await handle.sync();
      } finally {
        await handle.close();
      }
      try {
        await rename(tmp, this.path);
      } catch (e) {
        await rm(tmp, { force: true });
        throw e;
      }
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(e =>
      this.health("write-error", "Could not save: {error}", { error: (e as Error).message })
    );
    return next;
  }

  /** Waits for pending writes, e.g. before quitting. */
  flush() {
    return this.queue;
  }
}
