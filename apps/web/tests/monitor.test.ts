import { describe, expect, it } from "vitest";
import { addDays, zonedTime } from "@bridge/core/time-zone";
import { receivedLabel, sortEntries, type MonitorEntry } from "@/lib/monitor";

const entry = (code: string, sys: number | null, hr: number | null, upload: number | null = null): MonitorEntry => ({
  code,
  bloodPressure: { last: sys == null ? null : { systolic: sys, diastolic: 80, at: 0 }, day: sys == null ? null : { systolic: sys, diastolic: 80, count: 1 }, week: null },
  heartRate: { day: hr == null ? null : { avg: hr, min: hr, max: hr, count: 1 }, week: null },
  lastUploadAt: upload,
});

describe("monitoring page: sorting and words", () => {
  const rows = [entry("SYN-H10", 120, null), entry("SYN-H02", null, 70), entry("SYN-H01", 131, 80), entry("SYN-H03", 109, 70)];

  it("sorts by code (numbers in order) and by each column, the participants without a value always last", () => {
    expect(sortEntries(rows, "code", "asc").map((e) => e.code)).toEqual(["SYN-H01", "SYN-H02", "SYN-H03", "SYN-H10"]);
    expect(sortEntries(rows, "bpLast", "asc").map((e) => e.code)).toEqual(["SYN-H03", "SYN-H10", "SYN-H01", "SYN-H02"]);
    expect(sortEntries(rows, "bpLast", "desc").map((e) => e.code)).toEqual(["SYN-H01", "SYN-H10", "SYN-H03", "SYN-H02"]);
    // equal values: by code
    expect(sortEntries(rows, "hrDay", "asc").map((e) => e.code)).toEqual(["SYN-H02", "SYN-H03", "SYN-H01", "SYN-H10"]);
  });

  it("says when the last data arrived: today, yesterday, days ago", () => {
    const now = zonedTime(2026, 11, 30, 11, 5) * 1000;
    const today = zonedTime(2026, 11, 30);
    expect(receivedLabel((today + 10 * 3600 + 55 * 60) * 1000, now)).toBe("oggi 10:55");
    expect(receivedLabel((addDays(today, -1) + 8 * 3600) * 1000, now)).toBe("ieri 08:00");
    expect(receivedLabel((addDays(today, -3) + 12 * 3600) * 1000, now)).toBe("3 giorni fa");
    expect(receivedLabel(null, now)).toBe("–");
  });
});
