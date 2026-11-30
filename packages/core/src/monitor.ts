/**
 * HeartBridge's monitoring: each participant's blood pressure and heart rate of one day, as summaries
 * only (never the rows): the day's last blood pressure, the day's averages, minimum and maximum, and
 * the averages of the 7 days up to that day. Computed on the app's tables built by the Gima adapter
 * (gima/views.ts): blood_pressure_sample and heart_rate_sample, with its invalid values already left
 * out (GIMA_VALID). Days are those of the study's zone (time-zone.ts), whatever the machine's zone.
 * No thresholds, no classification: the values as they are.
 */
import type { SqlExecutor } from "./db/sql";
import { GIMA_VIEWS, HEART_RATE_VIEW } from "./gima/views";
import { addDays } from "./time-zone";

/** the app's tables the monitoring reads (the server builds only these, gima/views.ts) */
export const MONITOR_VIEWS = [GIMA_VIEWS.find((v) => v.name === "blood_pressure_sample")!, HEART_RATE_VIEW];

/** «Media ultimi 7 giorni»: the chosen day and the 6 before it */
export const MONITOR_DAYS = 7;

export interface MonitorPerson {
  code: string;
  bloodPressure: {
    /** the day's last measurement (time in seconds) */
    last: { systolic: number; diastolic: number; at: number } | null;
    /** the day's averages and how many measurements */
    day: { systolic: number; diastolic: number; count: number } | null;
    /** the average of the daily averages of the 7 days, and how many of them have measurements */
    week: { systolic: number; diastolic: number; days: number } | null;
  };
  heartRate: {
    day: { avg: number; min: number; max: number; count: number } | null;
    week: { avg: number; days: number } | null;
  };
}

/** one decimal: the summaries, not more precise than the device */
const r1 = (v: number) => Math.round(v * 10) / 10;
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;

/**
 * The summaries of `day` (a day start of the study's zone) for each participant, in the order given;
 * a participant with nothing in the 7 days has every value null.
 */
export async function monitorDay(db: SqlExecutor, people: { id: number; code: string }[], day: number): Promise<MonitorPerson[]> {
  // the 7 days' bounds: [bounds[i], bounds[i + 1]); the chosen day is the last one
  const bounds = Array.from({ length: MONITOR_DAYS + 1 }, (_, i) => addDays(day, i - (MONITOR_DAYS - 1)));
  const from = bounds[0];
  const to = bounds[MONITOR_DAYS];
  const dayOf = (t: number) => {
    let i = MONITOR_DAYS - 1;
    while (i > 0 && t < bounds[i]) i--;
    return i;
  };
  const bp = await db.all<{ user_id: number; timestamp: number; systolic: number; diastolic: number }>(
    "SELECT user_id, timestamp, systolic, diastolic FROM blood_pressure_sample WHERE timestamp >= ? AND timestamp < ? ORDER BY user_id, timestamp",
    [from, to],
  );
  const hr = await db.all<{ user_id: number; timestamp: number; heart_rate: number }>(
    "SELECT user_id, timestamp, heart_rate FROM heart_rate_sample WHERE timestamp >= ? AND timestamp < ? ORDER BY user_id, timestamp",
    [from, to],
  );
  const group = <T extends { user_id: number; timestamp: number }>(rows: T[]) => {
    const by = new Map<number, T[][]>();
    for (const row of rows) {
      let days = by.get(row.user_id);
      if (!days) by.set(row.user_id, (days = Array.from({ length: MONITOR_DAYS }, () => [])));
      days[dayOf(row.timestamp)].push(row);
    }
    return by;
  };
  const bpBy = group(bp);
  const hrBy = group(hr);
  const last = MONITOR_DAYS - 1;

  return people.map(({ id, code }) => {
    const b = bpBy.get(id);
    const h = hrBy.get(id);
    const bDays = (b ?? []).filter((d) => d.length);
    const hDays = (h ?? []).filter((d) => d.length);
    const bToday = b?.[last] ?? [];
    const hToday = h?.[last] ?? [];
    const lastBp = bToday[bToday.length - 1];
    const hValues = hToday.map((x) => x.heart_rate);
    return {
      code,
      bloodPressure: {
        last: lastBp ? { systolic: lastBp.systolic, diastolic: lastBp.diastolic, at: lastBp.timestamp } : null,
        day: bToday.length ? { systolic: r1(mean(bToday.map((x) => x.systolic))), diastolic: r1(mean(bToday.map((x) => x.diastolic))), count: bToday.length } : null,
        week: bDays.length
          ? {
              systolic: r1(mean(bDays.map((d) => mean(d.map((x) => x.systolic))))),
              diastolic: r1(mean(bDays.map((d) => mean(d.map((x) => x.diastolic))))),
              days: bDays.length,
            }
          : null,
      },
      heartRate: {
        day: hValues.length ? { avg: r1(mean(hValues)), min: Math.min(...hValues), max: Math.max(...hValues), count: hValues.length } : null,
        week: hDays.length ? { avg: r1(mean(hDays.map((d) => mean(d.map((x) => x.heart_rate))))), days: hDays.length } : null,
      },
    };
  });
}
