/**
 * The built web app (apps/web/dist or dist-heartbridge), served by the same server as the API: one
 * address, so the session cookie works without CORS. Only files inside the folder are served, with
 * long caching for the hashed files of assets/ and a check at every opening for the rest (index.html,
 * sw.js, the manifest: a new version arrives at the next opening).
 */
import { readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import type { Hono } from "hono";
import { compress } from "hono/compress";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

/**
 * The page's rules for the browser (Content-Security-Policy): everything from this address only;
 * 'wasm-unsafe-eval' lets SQLite's WebAssembly start; inline styles are allowed because the dialogs
 * (Radix) add a <style> element to lock the page's scroll. No inline script, no other site.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** Serves `dir` on every GET outside /api/; "/" is index.html. */
export function serveWebApp(app: Hono<any>, dir: string) {
  const root = resolve(dir);
  app.use("*", async (c, next) => {
    if (c.req.path.startsWith("/api/")) return next();
    await next();
    c.header("Content-Security-Policy", CONTENT_SECURITY_POLICY);
  });
  const gzip = compress();
  app.use("*", async (c, next) => (c.req.path.startsWith("/api/") ? next() : gzip(c, next)));
  app.get("*", async (c, next) => {
    if (c.req.path.startsWith("/api/")) return next();
    let path: string;
    try {
      path = decodeURIComponent(c.req.path);
    } catch {
      return c.text("Indirizzo non valido", 400);
    }
    if (path.includes("\0")) return c.text("Indirizzo non valido", 400);
    if (path.endsWith("/")) path += "index.html";
    const file = resolve(root, `.${path}`);
    // nothing outside the folder (.., encoded slashes, absolute paths)
    if (file !== root && !file.startsWith(root + sep)) return c.text("Non trovato", 404);
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) return next();
    const body = await readFile(file);
    const hashed = path.startsWith("/assets/");
    // (HEAD: Hono answers it with this GET handler, without the body)
    return c.body(new Uint8Array(body), 200, {
      "Content-Type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
      "Cache-Control": hashed ? "public, max-age=31536000, immutable" : "no-cache",
    });
  });
}
