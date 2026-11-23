import { describe, expect, it } from "vitest";
import { importFit } from "../src/lib/db/importer";
import { addDays, addDevice, ensureDefaultUser, sleepSessions, sleepTotal, startOfDay } from "../src/lib/db/repo";
import { BaseType as B } from "@bridge/synth/fit/decoder";
import { FitEncoder, toGarminTs } from "@bridge/synth/fit/encoder";
import { memoryDb } from "./helpers";

/** A made-up night in the structure of a vívosmart 5 SLEEP file (the messages and fields the band writes). */
function syntheticNight() {
  const t = (hm: string) => Date.parse(`2026-01-15T${hm}:00+01:00`) / 1000;
  const e = new FitEncoder();
  e.write(0, [{ num: 0, base: B.ENUM, value: 49 }, { num: 3, base: B.UINT32Z, value: 1234567890 }, { num: 4, base: B.UINT32, value: toGarminTs(t("08:55")) }]);
  e.write(273, [{ num: 253, base: B.UINT32, value: toGarminTs(t("08:55")) }, { num: 1, base: B.UINT16, value: 60 }]);
  for (const [hm, type] of [["01:20", 0], ["07:50", 1]] as const)
    e.write(21, [{ num: 253, base: B.UINT32, value: toGarminTs(t(hm)) }, { num: 0, base: B.ENUM, value: 74 }, { num: 1, base: B.ENUM, value: type }]);
  e.write(346, [{ num: 6, base: B.UINT8, value: 81 }, { num: 11, base: B.UINT8, value: 0 }]);
  const levels: [string, number][] = [
    ["01:50", 2], ["02:22", 3], ["03:30", 2], ["04:12", 4],
    ["05:30", 2], ["06:10", 3], ["06:58", 4], ["07:50", 2],
  ];
  for (const [hm, lvl] of levels) e.write(275, [{ num: 253, base: B.UINT32, value: toGarminTs(t(hm)) }, { num: 0, base: B.ENUM, value: lvl }]);
  e.write(382, [{ num: 0, base: B.UINT32, value: 6900 }, { num: 1, base: B.UINT8, value: 62 }]);
  return { data: e.finish(), t };
}

describe("sleep in the format of a vívosmart 5 SLEEP file", () => {
  it("one night from the sleep start/end events; each stage sample closes the stage (Gadgetbridge semantics)", async () => {
    const { db } = await memoryDb();
    const user = await ensureDefaultUser(db);
    const dev = await addDevice(db, { user_id: user.id, name: "vívosmart 5" });
    const { data, t } = syntheticNight();
    await importFit(db, { deviceId: dev.id, userId: user.id }, data);
    const day = startOfDay(t("12:00"));
    const nights = await sleepSessions(db, user.id, day, addDays(day, 1));
    expect(nights.length).toBe(1);
    const n = nights[0];
    expect(n.start).toBe(t("01:20"));
    expect(n.end).toBe(t("07:50"));
    // each sample closes its stage: deep 1 h 12, light 3 h 48, REM 1 h 30, total 6 h 30
    expect(n.minutes.deep).toBe(32 + 40);
    expect(n.minutes.light).toBe(30 + 68 + 78 + 52);
    expect(n.minutes.rem).toBe(42 + 48);
    expect(n.minutes.awake).toBe(0);
    expect(sleepTotal(n)).toBe(390);
    expect(n.score).toBe(81);
    expect(n.day).toBe(day);
    const restless = await db.all<{ timestamp: number }>("SELECT timestamp FROM sleep_restless_sample");
    expect(restless[0].timestamp).toBeGreaterThan(t("00:00")); // relative sleep_start is not used as a date
  });
});
