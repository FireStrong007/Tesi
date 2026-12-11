import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_SOURCE_URL } from "@bridge/core/project";
import { configSecrets, describeConfig, loadConfig } from "../src/config";

const base = { DATA_MODE: "file", DATA_FILE: "data/x.db" };

describe("configuration", () => {
  it("has development defaults and requires PUBLIC_ORIGIN in production", () => {
    const c = loadConfig(base, "/srv");
    expect(c).toMatchObject({ app: "lifebridge", port: 8787, publicOrigin: "http://localhost:5173", trustProxy: false, secureCookies: false });
    expect(c.sessionIdleMs).toEqual({ participant: 30 * 86_400_000, admin: 8 * 3_600_000 });
    expect(() => loadConfig({ ...base, NODE_ENV: "production" })).toThrow(/PUBLIC_ORIGIN/);
  });

  it("checks PUBLIC_ORIGIN and TRUST_PROXY; https gives secure cookies", () => {
    const c = loadConfig({ ...base, PUBLIC_ORIGIN: "https://lifebridge.example.org", TRUST_PROXY: "true" });
    expect(c).toMatchObject({ publicOrigin: "https://lifebridge.example.org", trustProxy: true, secureCookies: true });
    expect(() => loadConfig({ ...base, PUBLIC_ORIGIN: "https://lifebridge.example.org/app" })).toThrow(/senza percorso/);
    expect(() => loadConfig({ ...base, PUBLIC_ORIGIN: "non un indirizzo" })).toThrow(/non è un indirizzo/);
    expect(() => loadConfig({ ...base, TRUST_PROXY: "forse" })).toThrow(/TRUST_PROXY/);
  });

  it("backup mode: credentials apart from the URL, intervals configurable, never in the summary", () => {
    const env = { DATA_MODE: "backup", BACKUP_URL: "https://server.example.org/admin/backup", BACKUP_USERNAME: "u", BACKUP_PASSWORD: "PasswordDelBackup", BACKUP_INTERVAL_MIN: "30", SYNC_REFRESH_MIN_AGE_MIN: "2" };
    const c = loadConfig(env, "/srv");
    expect(c.data).toMatchObject({ mode: "backup", intervalMin: 30, minAgeMin: 2 });
    expect(JSON.stringify(describeConfig(c))).not.toContain("PasswordDelBackup");
    expect(() => loadConfig({ ...env, BACKUP_URL: "https://u:p@server.example.org/admin/backup" })).toThrow(/credenziali/);
    expect(() => loadConfig({ ...env, BACKUP_PASSWORD: "" })).toThrow(/BACKUP_PASSWORD/);
    expect(() => loadConfig({ ...base, APP: "altro" })).toThrow(/APP/);
    // the old name (VitaBridge, renamed LifeBridge): a message that says what to write instead
    expect(() => loadConfig({ ...base, APP: "vitabridge" })).toThrow(/APP=lifebridge/);
    expect(() => loadConfig({ ...base, ADMIN_USERNAME: "admin" })).toThrow(/insieme/);
  });

  it("passwords from files (Docker secrets): the final line break dropped, never with the variable too, never in the summary", () => {
    const d = mkdtempSync(join(tmpdir(), "bridge-config-"));
    writeFileSync(join(d, "admin.txt"), "Password-da-file-2026\n");
    writeFileSync(join(d, "backup.txt"), "Backup-da-file\r\n");
    writeFileSync(join(d, "vuoto.txt"), "\n");
    const env = { DATA_MODE: "backup", BACKUP_URL: "https://server.example.org/admin/backup", BACKUP_USERNAME: "u", BACKUP_PASSWORD_FILE: "backup.txt", ADMIN_USERNAME: "admin", ADMIN_PASSWORD_FILE: join(d, "admin.txt") };
    const c = loadConfig(env, d);
    expect(c.admin).toEqual({ username: "admin", password: "Password-da-file-2026" });
    expect(c.data).toMatchObject({ mode: "backup", password: "Backup-da-file" });
    expect(configSecrets(c)).toContain("Backup-da-file");
    expect(JSON.stringify(describeConfig(c))).not.toMatch(/da-file/);
    expect(() => loadConfig({ ...env, ADMIN_PASSWORD: "altra" }, d)).toThrow(/ADMIN_PASSWORD oppure ADMIN_PASSWORD_FILE/);
    expect(() => loadConfig({ ...env, BACKUP_PASSWORD_FILE: "manca.txt" }, d)).toThrow(/BACKUP_PASSWORD_FILE: non riesco a leggere/);
    expect(() => loadConfig({ ...env, ADMIN_PASSWORD_FILE: "vuoto.txt" }, d)).toThrow(/vuoto/);
    // the error names the file, never what it holds
    try {
      loadConfig({ ...env, BACKUP_PASSWORD: "x", BACKUP_PASSWORD_FILE: "backup.txt" }, d);
    } catch (e) {
      expect(String(e)).not.toContain("Backup-da-file");
    }
  });

  it("the web app's folder per app and the source code's address", () => {
    expect(loadConfig(base, "/srv").webDir).toBe(resolve("/srv", "apps/web/dist"));
    expect(loadConfig({ ...base, APP: "heartbridge" }, "/srv").webDir).toBe(resolve("/srv", "apps/web/dist-heartbridge"));
    const absolute = join(tmpdir(), "web");
    expect(loadConfig({ ...base, WEB_DIR: absolute }, "/srv").webDir).toBe(absolute);
    expect(loadConfig({ ...base, WEB_DIR: "web" }, "/srv").webDir).toBe(resolve("/srv", "web"));
    expect(loadConfig(base).sourceUrl).toBe(DEFAULT_SOURCE_URL);
    expect(loadConfig({ ...base, SOURCE_URL: "https://git.example.org/x" }).sourceUrl).toBe("https://git.example.org/x");
    expect(() => loadConfig({ ...base, SOURCE_URL: "ftp://x" })).toThrow(/SOURCE_URL/);
  });
});
