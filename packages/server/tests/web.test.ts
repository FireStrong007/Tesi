import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_SOURCE_URL } from "@bridge/core/project";
import { CONTENT_SECURITY_POLICY } from "../src/web";
import { tempDir, testServer } from "./helpers";

const dir = tempDir();

/** a built web app in miniature, with a file next to it that must never be served */
function webDir() {
  const root = join(dir, `web-${Math.random().toString(36).slice(2)}`);
  const web = join(root, "dist");
  mkdirSync(join(web, "assets"), { recursive: true });
  writeFileSync(join(web, "index.html"), "<!doctype html><title>VitaBridge</title>");
  writeFileSync(join(web, "sw.js"), "// service worker");
  writeFileSync(join(web, "manifest.webmanifest"), "{}");
  writeFileSync(join(web, "assets", "index-abc123.js"), "console.log(1)".repeat(200));
  writeFileSync(join(web, "assets", "sqlite3-xyz.wasm"), Buffer.from([0, 97, 115, 109]));
  writeFileSync(join(root, "segreto.txt"), "non deve uscire");
  return web;
}

describe("the web app from the same server", () => {
  it("serves the built app: index.html, the hashed files cached for long, the rest checked at every opening", async () => {
    const s = await testServer({ dir, env: { WEB_DIR: webDir() } });
    const c = s.client();
    const index = await c.get("/");
    expect(index.status).toBe(200);
    expect(index.text).toContain("<title>VitaBridge</title>");
    expect(index.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(index.headers.get("cache-control")).toBe("no-cache");
    expect(index.headers.get("content-security-policy")).toBe(CONTENT_SECURITY_POLICY);
    expect(index.headers.get("x-content-type-options")).toBe("nosniff");
    expect(index.headers.get("x-frame-options")).toBe("DENY");
    expect((await c.get("/index.html")).text).toBe(index.text);

    const js = await c.req("GET", "/assets/index-abc123.js", undefined, { "accept-encoding": "gzip" });
    expect(js.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    expect(js.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(js.headers.get("content-encoding")).toBe("gzip");
    expect((await c.get("/assets/sqlite3-xyz.wasm")).headers.get("content-type")).toBe("application/wasm");
    expect((await c.get("/sw.js")).headers.get("cache-control")).toBe("no-cache");
    expect((await c.get("/manifest.webmanifest")).headers.get("content-type")).toBe("application/manifest+json; charset=utf-8");

    const head = await s.app.request("/", { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
  });

  it("never serves anything outside the folder, and never covers the API", async () => {
    const s = await testServer({ dir, env: { WEB_DIR: webDir() } });
    const c = s.client();
    for (const path of ["/../segreto.txt", "/%2e%2e/segreto.txt", "/assets/..%2f..%2fsegreto.txt", "/%2e%2e%5csegreto.txt", "/assets/%00.js", "/%E0%A4%A"]) {
      const r = await c.get(path);
      expect([400, 404], path).toContain(r.status);
      expect(r.text, path).not.toContain("non deve uscire");
    }
    expect((await c.get("/non-esiste.js")).status).toBe(404);
    const api = await c.get("/api/non-esiste");
    expect(api.status).toBe(404);
    expect(api.body).toEqual({ error: "Risorsa non trovata." });
    expect(api.headers.get("cache-control")).toBe("no-store");
    expect((await c.get("/api/auth/me")).body).toMatchObject({ account: null });
  });

  it("without a built app the server answers on /api only, and says so in the log", async () => {
    const s = await testServer({ dir, env: { WEB_DIR: join(dir, "nessuna-build") } });
    expect((await s.client().get("/")).status).toBe(404);
    expect((await s.client().get("/api/health")).status).toBe(200);
    expect(s.logs.join("\n")).toMatch(/web app non è compilata/);
  });

  it("https only (HSTS) when the public address is https", async () => {
    const https = await testServer({ dir, env: { WEB_DIR: webDir() } });
    expect((await https.client().get("/")).headers.get("strict-transport-security")).toBe("max-age=31536000");
    const http = await testServer({ dir, env: { WEB_DIR: webDir(), PUBLIC_ORIGIN: "http://localhost:8787" } });
    expect((await http.client().get("/")).headers.get("strict-transport-security")).toBeNull();
  });
});

describe("/api/health", () => {
  it("answers without a session: the process is up and whether a data copy is in use, nothing else", async () => {
    const s = await testServer({ dir, app: "heartbridge" });
    const r = await s.client().get("/api/health");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ status: "ok", app: "heartbridge", data: "ready" });
  });
});

describe("where the source code is (AGPL-3.0)", () => {
  it("the app gets it before and after the login; SOURCE_URL overrides the default", async () => {
    const s = await testServer({ dir });
    expect((await s.client().get("/api/auth/me")).body.sourceUrl).toBe(DEFAULT_SOURCE_URL);
    const other = await testServer({ dir, env: { SOURCE_URL: "https://git.example.org/studio/bridge" } });
    const c = other.client();
    expect((await c.get("/api/auth/me")).body.sourceUrl).toBe("https://git.example.org/studio/bridge");
    const me = await c.login("admin", "Amministratore-2026!");
    expect(me.body).toMatchObject({ sourceUrl: "https://git.example.org/studio/bridge" });
  });
});
