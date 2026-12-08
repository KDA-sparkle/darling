import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { LocalizedError } from "@activity-shared/i18n";
import { assetIdSchema } from "@activity-shared/schemas";

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export type ImageType = "png" | "jpg" | "webp" | "gif";

/** Identifies an image by its leading bytes; the file extension isn't trusted. */
export function sniffImageType(buf: Uint8Array): ImageType | null {
  const b = (i: number) => buf[i] ?? -1;
  if (
    b(0) === 0x89 &&
    b(1) === 0x50 &&
    b(2) === 0x4e &&
    b(3) === 0x47 &&
    b(4) === 0x0d &&
    b(5) === 0x0a &&
    b(6) === 0x1a &&
    b(7) === 0x0a
  )
    return "png";
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "jpg";
  if (b(0) === 0x47 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x38) return "gif";
  if (
    b(0) === 0x52 &&
    b(1) === 0x49 &&
    b(2) === 0x46 &&
    b(3) === 0x46 &&
    b(8) === 0x57 &&
    b(9) === 0x45 &&
    b(10) === 0x42 &&
    b(11) === 0x50
  )
    return "webp";
  return null;
}

export const MIME: Record<ImageType, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif"
};

export class AssetError extends LocalizedError {}

/** Content-addressed copy of user-chosen images inside the app data folder. */
export class AssetStore {
  readonly dir: string;

  constructor(dataDir: string) {
    this.dir = join(dataDir, "assets");
    mkdirSync(this.dir, { recursive: true });
  }

  async importFile(path: string): Promise<string> {
    const info = await stat(path);
    if (!info.isFile()) throw new AssetError("That isn't a file");
    if (info.size > MAX_IMAGE_BYTES)
      throw new AssetError("Images are limited to {size} MB", { size: MAX_IMAGE_BYTES / 1024 / 1024 });
    if (info.size === 0) throw new AssetError("The file is empty");
    const data = await readFile(path);
    return this.importBuffer(data);
  }

  async importBuffer(data: Buffer): Promise<string> {
    if (data.length > MAX_IMAGE_BYTES)
      throw new AssetError("Images are limited to {size} MB", { size: MAX_IMAGE_BYTES / 1024 / 1024 });
    const type = sniffImageType(data);
    if (!type) throw new AssetError("Unsupported image. Use PNG, JPEG, WebP or GIF.");
    const id = `${createHash("sha256").update(data).digest("hex")}.${type}`;
    const target = join(this.dir, id);
    if (!existsSync(target)) await writeFile(target, data);
    return id;
  }

  /** Returns an absolute path only for a well-formed asset id that exists. */
  resolve(id: string): string | null {
    if (!assetIdSchema.safeParse(id).success) return null;
    const p = join(this.dir, id);
    return existsSync(p) ? p : null;
  }

  exists(id: string) {
    return this.resolve(id) !== null;
  }

  /** Deletes stored images no preset references anymore. */
  async collectGarbage(referenced: Set<string>) {
    let removed = 0;
    for (const name of readdirSync(this.dir)) {
      if (assetIdSchema.safeParse(name).success && !referenced.has(name)) {
        await rm(join(this.dir, name), { force: true });
        removed++;
      }
    }
    return removed;
  }
}
