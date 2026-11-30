import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { addDays, dayKey, fromDayKey, startOfDay } from "@bridge/core/time-zone";
import { runAdminCommand } from "../src/admin-cli";
import { AuthStore, MIGRATIONS } from "../src/auth/store";
import { ADMIN, NOW, participantClients, syntheticDb, tempDir, testServer, type TestServer } from "./helpers";

const dir = tempDir();
const COHORT = 6;
const gima = () => syntheticDb("heartbridge", dir, 3, COHORT);
const today = dayKey(NOW.getTime() / 1000);

/** admin:create on the server's accounts database; logs the new administrator in with a password of their own */
async function newAdmin(s: TestServer, name: string, ...flags: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const env = { APP: s.config.app, AUTH_DB: s.config.authDb, DATA_FILE: s.config.data.mode === "file" ? s.config.data.file : "" };
  const code = await runAdminCommand(["create", name, ...flags], env, dir, { out: (l) => out.push(l), err: (l) => err.push(l) });
  const temp = out.map((l) => /^Password temporanea: (\S+)$/.exec(l)?.[1]).find(Boolean);
  if (code !== 0 || !temp) return { code, out, err, client: null };
  const c = s.client();
  await c.login(name, temp);
  await c.post("/api/auth/password", { currentPassword: temp, newPassword: `Nuova-password-${name}-2026` });
  return { code, out, err, client: c };
}

interface Entry {
  code: string;
  bloodPressure: { last: { systolic: number; diastolic: number; at: number } | null; day: { systolic: number; diastolic: number; count: number } | null; week: { systolic: number; diastolic: number; days: number } | null };
  heartRate: { day: { avg: number; min: number; max: number; count: number } | null; week: { avg: number; days: number } | null };
  lastUploadAt: number | null;
}
type Daily = { day: string; dataTakenAt: number; participants: Entry[] };

describe("monitoring (HeartBridge): who may see it", () => {
  it("401 without a session, 403 for a participant and for an administrator without «monitoraggio», 200 with it", async () => {
    const s = await testServer({ app: "heartbridge", dir, dataFile: gima() });
    expect((await s.client().get("/api/monitor/daily")).status).toBe(401);

    const { admin, participants } = await participantClients(s, ["SYN-H01"]);
    const p = participants.get("SYN-H01")!.client;
    expect(await p.get("/api/monitor/daily")).toMatchObject({ status: 403, body: { code: "forbidden" } });
    // the participant's own data still work
    expect((await p.get("/api/data/counts")).status).toBe(200);

    // the first administrator of HeartBridge: both permissions
    const me = await admin.get<{ account: { permissions: unknown } }>("/api/auth/me");
    expect(me.body.account.permissions).toEqual({ accounts: true, monitor: true });
    expect((await admin.get("/api/monitor/daily")).status).toBe(200);

    // «gestione account» only: the accounts yes, the monitoring no
    const manager = await newAdmin(s, "gestore", "--permessi", "gestione");
    expect(manager.out).toContain("Permessi: gestione account.");
    expect((await manager.client!.get("/api/admin/participants")).status).toBe(200);
    expect(await manager.client!.get("/api/monitor/daily")).toMatchObject({ status: 403, body: { code: "forbidden" } });

    // «monitoraggio» only: the monitoring and the data's state, not the accounts nor their log
    const doctor = await newAdmin(s, "medico", "--permessi=monitoraggio");
    expect((await doctor.client!.get("/api/monitor/daily")).status).toBe(200);
    expect((await doctor.client!.get("/api/admin/status")).status).toBe(200);
    for (const path of ["/api/admin/participants", "/api/admin/audit"]) expect((await doctor.client!.get(path)).status, path).toBe(403);
    expect((await doctor.client!.post("/api/admin/accounts", { participantId: 1, code: "SYN-H02" })).status).toBe(403);

    // not a permission: refused, nothing created
    expect((await newAdmin(s, "nessuno", "--permessi", "")).code).toBe(2);
    expect((await newAdmin(s, "altro", "--permessi", "tutto")).err[0]).toMatch(/Permesso sconosciuto/);
  });

  it("VitaBridge has no monitoring: the route does not exist, the permission cannot be given", async () => {
    const s = await testServer({ app: "vitabridge", dir });
    const admin = s.client();
    await admin.login(ADMIN.username, ADMIN.password);
    expect((await admin.get<{ account: { permissions: unknown } }>("/api/auth/me")).body.account.permissions).toEqual({ accounts: true, monitor: false });
    expect((await admin.get("/api/monitor/daily")).status).toBe(404);
    const r = await newAdmin(s, "medico", "--permessi", "monitoraggio");
    expect(r.code).toBe(2);
    expect(r.err[0]).toMatch(/solo in HeartBridge/);
  });

  it("the administrators made before the permissions: account management everywhere, the monitoring in HeartBridge", () => {
    for (const app of ["heartbridge", "vitabridge"] as const) {
      const file = join(dir, `old-auth-${app}.db`);
      // an accounts database as it was before (3 migrations), with one administrator and its log
      const old = new DatabaseSync(file);
      for (const m of MIGRATIONS.slice(0, 3)) old.exec(m);
      old.exec("PRAGMA user_version = 3");
      old.exec("INSERT INTO account (username, password_hash, role, must_change_password, created_at) VALUES ('vecchio', 'x', 'admin', 0, 1)");
      old.exec("INSERT INTO audit_log (at, actor_username, action) VALUES (1, 'cli:test', 'password_reset')");
      old.close();
      const auth = new AuthStore(file, { participant: 1, admin: 1 }, Date.now, { app });
      const a = auth.list().find((x) => x.username === "vecchio")!;
      expect(a.permissions, app).toEqual({ accounts: true, monitor: app === "heartbridge" });
      expect(auth.auditLog()).toHaveLength(1);
      auth.close();
    }
  });
});

describe("monitoring (HeartBridge): what it answers", () => {
  it("only the expected summaries for every participant: no rows, nothing but blood pressure and heart rate", async () => {
    const s = await testServer({ app: "heartbridge", dir, dataFile: gima() });
    const admin = s.client();
    await admin.login(ADMIN.username, ADMIN.password);
    const r = await admin.get<Daily>("/api/monitor/daily");
    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(["dataTakenAt", "day", "participants"]);
    expect(r.body.day).toBe(today);
    const codes = (s.data.current().db.prepare("SELECT name FROM participant ORDER BY name").all() as { name: string }[]).map((x) => x.name);
    expect(r.body.participants.map((p) => p.code).sort()).toEqual(codes);
    // every key, at every level: nothing else; the values are numbers (or the code, or null)
    const leaves = (v: unknown): unknown[] => (v && typeof v === "object" ? Object.values(v).flatMap(leaves) : [v]);
    const allowed = {
      code: "string",
      bloodPressure: { last: ["systolic", "diastolic", "at"], day: ["systolic", "diastolic", "count"], week: ["systolic", "diastolic", "days"] },
      heartRate: { day: ["avg", "min", "max", "count"], week: ["avg", "days"] },
      lastUploadAt: true,
    };
    for (const p of r.body.participants) {
      expect(Object.keys(p).sort()).toEqual(Object.keys(allowed).sort());
      for (const [group, parts] of [["bloodPressure", allowed.bloodPressure], ["heartRate", allowed.heartRate]] as const) {
        const g = p[group] as Record<string, Record<string, unknown> | null>;
        expect(Object.keys(g).sort(), `${p.code} ${group}`).toEqual(Object.keys(parts).sort());
        for (const [k, fields] of Object.entries(parts)) if (g[k]) expect(Object.keys(g[k]!).sort(), `${p.code} ${group}.${k}`).toEqual([...fields].sort());
      }
      expect(leaves(p).every((x) => x === null || typeof x === "number" || x === p.code), p.code).toBe(true);
    }
    // no participant id, no device, no other measure
    expect(r.text).not.toMatch(/"(id|participantId|user_id|USER_ID|device|devices|spo2|temperature|steps|ecg|sleep)"/i);
  });

  it("the cases the page shows: values, no blood pressure, no data at all, no measurements today, data from days ago", async () => {
    const s = await testServer({ app: "heartbridge", dir, dataFile: gima() });
    const admin = s.client();
    await admin.login(ADMIN.username, ADMIN.password);
    const { participants } = (await admin.get<Daily>("/api/monitor/daily")).body;
    const by = new Map(participants.map((p) => [p.code, p]));
    const dayStart = fromDayKey(today) * 1000;

    const h1 = by.get("SYN-H01")!;
    expect(h1.bloodPressure.last!.at).toBeGreaterThanOrEqual(dayStart);
    expect(h1.bloodPressure.day!.count).toBeGreaterThan(0);
    expect(h1.bloodPressure.week!.days).toBe(7); // three weeks of synthetic data: all 7 days
    expect(h1.heartRate.day!.min).toBeLessThanOrEqual(h1.heartRate.day!.avg);
    expect(h1.heartRate.day!.max).toBeGreaterThanOrEqual(h1.heartRate.day!.avg);
    // SYN-H04: no blood pressure at all, the heart rate yes
    expect(by.get("SYN-H04")!.bloodPressure).toEqual({ last: null, day: null, week: null });
    expect(by.get("SYN-H04")!.heartRate.day).not.toBeNull();
    // SYN-H05: a watch, no data
    expect(by.get("SYN-H05")).toMatchObject({ bloodPressure: { last: null, day: null, week: null }, heartRate: { day: null, week: null } });
    // SYN-K003: nothing today, the days before yes
    expect(by.get("SYN-K003")).toMatchObject({ bloodPressure: { last: null, day: null }, heartRate: { day: null } });
    expect(by.get("SYN-K003")!.heartRate.week!.days).toBeGreaterThan(0);
    // SYN-K004: data until three days ago
    const k4 = by.get("SYN-K004")!;
    expect(k4.heartRate.day).toBeNull();
    expect(k4.lastUploadAt!).toBeLessThan(addDays(startOfDay(NOW.getTime() / 1000), -2) * 1000);

    // another day: its own values; a wrong day is refused
    const before = await admin.get<Daily>(`/api/monitor/daily?day=${dayKey(addDays(fromDayKey(today), -3))}`);
    expect(before.body.participants.find((p) => p.code === "SYN-K003")!.heartRate.day).toBeNull(); // skipped three days ago too
    expect(before.body.participants.find((p) => p.code === "SYN-K004")!.heartRate.day).not.toBeNull();
    for (const bad of ["2026-02-30", "26-11-20", "oggi", "2026-11-20T00:00"]) expect((await admin.get(`/api/monitor/daily?day=${bad}`)).status, bad).toBe(400);
  });

  it("every look in the audit log: who, when, which day; the same person and day once in 5 minutes", async () => {
    const s = await testServer({ app: "heartbridge", dir, dataFile: gima() });
    const admin = s.client();
    await admin.login(ADMIN.username, ADMIN.password);
    const views = () => s.auth.auditLog().filter((e) => e.action === "monitor_viewed");
    await admin.get("/api/monitor/daily");
    await admin.get("/api/monitor/daily");
    s.clock.t += 4 * 60_000;
    await admin.get(`/api/monitor/daily?day=${today}`);
    expect(views()).toHaveLength(1);
    expect(views()[0]).toMatchObject({ actorUsername: ADMIN.username, detail: `giorno ${today}`, at: NOW.getTime() });
    // another day: its own line
    const yesterday = dayKey(addDays(fromDayKey(today), -1));
    await admin.get(`/api/monitor/daily?day=${yesterday}`);
    expect(views().map((e) => e.detail)).toEqual([`giorno ${yesterday}`, `giorno ${today}`]);
    // 5 minutes after the first line: a new one
    s.clock.t += 61_000;
    await admin.get("/api/monitor/daily");
    expect(views()).toHaveLength(3);
    // a refused request is not a look
    const { participants } = await participantClients(s, ["SYN-H02"]);
    await participants.get("SYN-H02")!.client.get("/api/monitor/daily");
    expect(views()).toHaveLength(3);
    // and the log is shown to who manages the accounts
    const log = await admin.get<{ entries: { action: string; detail: string }[] }>("/api/admin/audit");
    expect(log.body.entries.filter((e) => e.action === "monitor_viewed")).toHaveLength(3);
  });
});
