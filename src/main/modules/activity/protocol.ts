import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";

import { protocol } from "electron";

import { MIME, sniffImageType, type AssetStore } from "./services/assets";

/**
 * app://bundle/... serves the built renderer (instead of file://).
 * app://asset/<sha256>.<ext> serves images the user imported, by validated id only.
 */
export const APP_SCHEME = "app";
export const BUNDLE_ORIGIN = "app://bundle";

export const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' app: data: blob: https:",
  "font-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'"
].join("; ");

/** Dev server needs inline scripts for React Fast Refresh and a websocket for HMR. Development only. */
export const DEV_CSP = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' app: data: blob: https:",
  "font-src 'self'",
  "connect-src 'self' ws://localhost:* http://localhost:*",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'"
].join("; ");

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".json": "application/json"
};

export function registerSchemePrivileges() {
  protocol.registerSchemesAsPrivileged([
    { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: false, corsEnabled: false } }
  ]);
}

const notFound = () => new Response("Not found", { status: 404 });

export function handleAppProtocol(rendererDir: string, assets: AssetStore) {
  const root = normalize(rendererDir + sep);

  protocol.handle(APP_SCHEME, async request => {
    const url = new URL(request.url);

    if (url.host === "asset") {
      const id = decodeURIComponent(url.pathname.slice(1));
      const path = assets.resolve(id);
      if (!path) return notFound();
      const data = await readFile(path);
      const type = sniffImageType(data);
      if (!type) return notFound();
      return new Response(data, {
        headers: {
          "content-type": MIME[type],
          "x-content-type-options": "nosniff",
          "cache-control": "max-age=31536000, immutable"
        }
      });
    }

    if (url.host !== "bundle") return notFound();
    const rel = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
    const file = normalize(join(root, rel));
    if (!file.startsWith(root)) return notFound();
    try {
      const data = await readFile(file);
      return new Response(data, {
        headers: {
          "content-type": TYPES[extname(file)] ?? "application/octet-stream",
          "content-security-policy": CSP,
          "x-content-type-options": "nosniff"
        }
      });
    } catch {
      return notFound();
    }
  });
}
