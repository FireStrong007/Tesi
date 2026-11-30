/**
 * The monitoring page's pure parts (HeartBridge, GET /api/monitor/daily): the answer's types, the
 * columns it can be sorted by and the words around the values. No thresholds and no colours: every
 * value is shown the same way.
 */
import { fmtDayMonth, fmtInt, fmtTime } from "@bridge/core/format";
import { addDays, startOfDay } from "@bridge/core/time-zone";

export interface MonitorEntry {
  code: string;
  bloodPressure: {
    /** time in ms */
    last: { systolic: number; diastolic: number; at: number } | null;
    day: { systolic: number; diastolic: number; count: number } | null;
    week: { systolic: number; diastolic: number; days: number } | null;
  };
  heartRate: { day: { avg: number; min: number; max: number; count: number } | null; week: { avg: number; days: number } | null };
  /** the last upload from the phone, ms */
  lastUploadAt: number | null;
}
export interface MonitorDaily {
  day: string;
  dataTakenAt: number;
  participants: MonitorEntry[];
}

export type SortKey = "code" | "bpLast" | "bpDay" | "bpWeek" | "hrDay" | "hrWeek" | "lastUpload";

/** the value a column sorts by (blood pressure: the systolic); null when there is none */
const valueOf: Record<SortKey, (e: MonitorEntry) => number | string | null> = {
  code: (e) => e.code,
  bpLast: (e) => e.bloodPressure.last?.systolic ?? null,
  bpDay: (e) => e.bloodPressure.day?.systolic ?? null,
  bpWeek: (e) => e.bloodPressure.week?.systolic ?? null,
  hrDay: (e) => e.heartRate.day?.avg ?? null,
  hrWeek: (e) => e.heartRate.week?.avg ?? null,
  lastUpload: (e) => e.lastUploadAt,
};

/** sorted by a column; the participants without a value always last; equal values by code */
export function sortEntries(entries: MonitorEntry[], key: SortKey, dir: "asc" | "desc"): MonitorEntry[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...entries].sort((a, b) => {
    const x = valueOf[key](a);
    const y = valueOf[key](b);
    if (x == null || y == null) return x == null && y == null ? a.code.localeCompare(b.code) : x == null ? 1 : -1;
    const c = typeof x === "string" ? x.localeCompare(String(y), "it", { numeric: true }) : x - (y as number);
    return c !== 0 ? sign * c : a.code.localeCompare(b.code);
  });
}

/** a participant with blood pressure or heart rate on the chosen day */
export const hasDayData = (e: MonitorEntry) => !!(e.bloodPressure.day || e.heartRate.day);

/** «118/76» */
export const pressure = (p: { systolic: number; diastolic: number }) => `${fmtInt(p.systolic)}/${fmtInt(p.diastolic)}`;

/** «oggi» or «il giorno» in the words under the values */
export const dayWords = (isToday: boolean) => (isToday ? "oggi" : "nel giorno");

/** a time on the chosen day: «oggi 10:42», or «ore 10:42» on another day */
export const timeOnDay = (ms: number, isToday: boolean) => `${isToday ? "oggi" : "ore"} ${fmtTime(ms / 1000)}`;

/** «7 giorni su 7 con misure» */
export const daysWith = (n: number) => `${n} ${n === 1 ? "giorno" : "giorni"} su 7 con misure`;

/** when the last data arrived, from now: «oggi 10:55», «ieri 08:05», «3 giorni fa», a date after a month */
export function receivedLabel(ms: number | null, nowMs: number): string {
  if (ms == null) return "–";
  const t = ms / 1000;
  const today = startOfDay(nowMs / 1000);
  if (t >= today) return `oggi ${fmtTime(t)}`;
  if (t >= addDays(today, -1)) return `ieri ${fmtTime(t)}`;
  let n = 2;
  while (n <= 30 && t < addDays(today, -n)) n++;
  return n <= 30 ? `${n} giorni fa` : fmtDayMonth(t);
}
