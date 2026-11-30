import { describe, expect, it } from "vitest";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { oo1Executor, type Oo1Db, type SqlExecutor } from "../src/db/sql";
import { GIMA_SCHEMA } from "../src/gima/schema";
import { MONITOR_VIEWS, monitorDay } from "../src/monitor";
import { createViews } from "../src/server/views";
import { addDays, zonedTime } from "../src/time-zone";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sqlite3 = await (sqlite3InitModule as any)({ print: () => {}, printErr: () => {} });

const day = zonedTime(2026, 11, 11); // Wednesday 11 November, midnight in Rome
/** ms (like the server) of a wall-clock time in Rome, `d` days from the chosen day */
const at = (d: number, h: number, m = 0) => (addDays(day, d) + h * 3600 + m * 60) * 1000;

async function db(): Promise<SqlExecutor> {
  const raw = new sqlite3.oo1.DB(":memory:") as Oo1Db;
  raw.exec({ sql: GIMA_SCHEMA });
  const x = oo1Executor(raw);
  await x.run("INSERT INTO participant (id, name, api_key_hash, created_at) VALUES (1, 'P1', 'a', 0), (2, 'P2', 'b', 0), (3, 'P3', 'c', 0)");
  await x.run("INSERT INTO device (id, participant_id, name, identifier) VALUES (1, 1, 'w', 'x1'), (2, 2, 'w', 'x2'), (3, 3, 'w', 'x3')");
  return x;
}
const insert = (x: SqlExecutor, table: string, cols: string[], user: number, rows: unknown[][]) =>
  x.batch(rows.map((r) => ({ sql: `INSERT INTO ${table} (${cols.join(", ")}, DEVICE_ID, USER_ID) VALUES (${cols.map(() => "?").join(", ")}, ${user}, ${user})`, params: r as never[] })));

describe("monitoring: blood pressure and heart rate of one day, summaries only", () => {
  it("the day's last measurement, averages, minimum and maximum; the 7 days up to the day; invalid values left out", async () => {
    const x = await db();
    await insert(x, "GIMA_BLOOD_PRESSURE_SAMPLE", ["TIMESTAMP", "BP_SYSTOLIC", "BP_DIASTOLIC"], 1, [
      [at(-7, 10), 200, 100], // 8 days back: not in the 7 days
      [at(-6, 8), 120, 80], // the first of the 7 days
      [at(-1, 23, 30), 140, 90], // 23:30 of the day before: the day before
      [at(0, 0, 10), 110, 70], // 00:10: the chosen day
      [at(0, 12), 0, 0], // not measured
      [at(0, 18), 130, 86], // the day's last
      [at(1, 0, 5), 150, 95], // the next day
    ]);
    await insert(x, "GIMA_HEART_RATE_SAMPLE", ["TIMESTAMP", "HEART_RATE"], 1, [
      [at(-2, 9), 80],
      [at(-2, 10), 80],
      [at(-2, 11), 80],
      [at(-2, 12), 80],
      [at(0, 7), 60],
      [at(0, 8), 0], // not measured
      [at(0, 9), 72],
      [at(0, 23, 50), 90],
    ]);
    // P3: only 8 days back
    await insert(x, "GIMA_BLOOD_PRESSURE_SAMPLE", ["TIMESTAMP", "BP_SYSTOLIC", "BP_DIASTOLIC"], 3, [[at(-7, 23, 59), 125, 82]]);
    await createViews(x, MONITOR_VIEWS);
    const [p1, p2, p3] = await monitorDay(x, [{ id: 1, code: "P1" }, { id: 2, code: "P2" }, { id: 3, code: "P3" }], day);

    expect(p1.bloodPressure.last).toEqual({ systolic: 130, diastolic: 86, at: at(0, 18) / 1000 });
    expect(p1.bloodPressure.day).toEqual({ systolic: 120, diastolic: 78, count: 2 });
    // the average of the daily averages (120/80, 140/90, 120/78), not of the measurements
    expect(p1.bloodPressure.week).toEqual({ systolic: 126.7, diastolic: 82.7, days: 3 });
    expect(p1.heartRate.day).toEqual({ avg: 74, min: 60, max: 90, count: 3 });
    // (74 + 80) / 2: a day with four measurements weighs as much as the others (all of them: 77.4)
    expect(p1.heartRate.week).toEqual({ avg: 77, days: 2 });

    const nothing = { bloodPressure: { last: null, day: null, week: null }, heartRate: { day: null, week: null } };
    expect(p2).toEqual({ code: "P2", ...nothing });
    expect(p3).toEqual({ code: "P3", ...nothing });
  });

  it("days of the study's zone across the change of time (25 October): no hour moves to another day", async () => {
    const x = await db();
    const oct26 = zonedTime(2026, 10, 26);
    const ms = (y: number, mo: number, d: number, h: number, m = 0) => zonedTime(y, mo, d, h, m) * 1000;
    await insert(x, "GIMA_HEART_RATE_SAMPLE", ["TIMESTAMP", "HEART_RATE"], 1, [
      [ms(2026, 10, 25, 2, 30), 70], // the hour that happens twice: 25 October
      [ms(2026, 10, 25, 23, 30), 66], // 25 October, winter time
      [ms(2026, 10, 26, 0, 30), 64], // 26 October
    ]);
    await createViews(x, MONITOR_VIEWS);
    const [p] = await monitorDay(x, [{ id: 1, code: "P1" }], oct26);
    expect(p.heartRate.day).toEqual({ avg: 64, min: 64, max: 64, count: 1 });
    expect(p.heartRate.week).toEqual({ avg: 66, days: 2 }); // (68 + 64) / 2
  });
});
