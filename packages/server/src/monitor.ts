/**
 * HeartBridge's monitoring (GET /api/monitor/daily): every participant's blood pressure and heart
 * rate of one day as summaries (core/monitor.ts), for administrators with the «monitoraggio»
 * permission. Like the comparison, the data copy is never written: it is ATTACHed read-only to an
 * in-memory working database where only the two app tables it needs are built, as TEMP views of
 * core's Gima adapter. Results are kept per data copy and day.
 */
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import type { Dataset } from "@bridge/core/datasets";
import { MONITOR_VIEWS, monitorDay, type MonitorPerson } from "@bridge/core/monitor";
import { createViews } from "@bridge/core/server/views";
import type { DataSnapshot } from "./data-source";
import { participantsOverview } from "./participant-data";
import { executor } from "./sqlite";

/** one participant in the answer: the summaries, times in milliseconds like the rest of the API */
export interface MonitorEntry {
  code: string;
  bloodPressure: {
    last: { systolic: number; diastolic: number; at: number } | null;
    day: MonitorPerson["bloodPressure"]["day"];
    week: MonitorPerson["bloodPressure"]["week"];
  };
  heartRate: MonitorPerson["heartRate"];
  /** the last upload from the phone (device.last_successful_upload_at), ms */
  lastUploadAt: number | null;
}

const KEEP = 60;

export class MonitorService {
  private cache = new Map<string, Promise<MonitorEntry[]>>();

  constructor(private ds: Dataset) {}

  /** the summaries of `day` (its start in the study's zone, seconds) from the copy `snap` */
  daily(snap: DataSnapshot, dayKey: string, day: number): Promise<MonitorEntry[]> {
    const key = `${snap.version}|${dayKey}`;
    let p = this.cache.get(key);
    if (!p) {
      // a new copy of the data: the old results go
      for (const k of this.cache.keys()) if (!k.startsWith(`${snap.version}|`) || this.cache.size >= KEEP) this.cache.delete(k);
      p = this.compute(snap, day);
      p.catch(() => this.cache.delete(key));
      this.cache.set(key, p);
    }
    return p;
  }

  private async compute(snap: DataSnapshot, day: number): Promise<MonitorEntry[]> {
    const people = participantsOverview(snap.db, this.ds);
    const url = pathToFileURL(snap.file);
    url.searchParams.set("mode", "ro");
    url.searchParams.set("immutable", "1");
    const work = new DatabaseSync(":memory:");
    try {
      work.prepare("ATTACH DATABASE ? AS src").run(url.href);
      const db = executor(work);
      await createViews(db, MONITOR_VIEWS);
      const summaries = await monitorDay(db, people, day);
      return summaries.map((s, i) => ({
        code: s.code,
        bloodPressure: { ...s.bloodPressure, last: s.bloodPressure.last && { ...s.bloodPressure.last, at: s.bloodPressure.last.at * 1000 } },
        heartRate: s.heartRate,
        lastUploadAt: people[i].lastUploadAt,
      }));
    } finally {
      work.close();
    }
  }
}
