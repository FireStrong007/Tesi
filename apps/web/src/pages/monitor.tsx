/**
 * Monitoraggio (HeartBridge, administrators with the «monitoraggio» permission): every participant's
 * blood pressure and heart rate of one day, as summaries (GET /api/monitor/daily). Every look is in
 * the audit log (the server records it). No thresholds, no warnings, no colours: every value is shown
 * the same way; the rows open nothing.
 * Computer: one table with the columns grouped (Pressione, Battito) and sorting; phone: one card per
 * participant.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowDownIcon, ArrowUpIcon, InfoIcon, Loader2Icon, SearchIcon } from "lucide-react";
import { fmtInt } from "@bridge/core/format";
import { dayKey, startOfDay } from "@bridge/core/time-zone";
import { DateNav, PageBody, PageHeader } from "@/components/page";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { apiGet, errorMessage } from "@/lib/api";
import { dayWords, daysWith, hasDayData, pressure, receivedLabel, sortEntries, timeOnDay, type MonitorDaily, type MonitorEntry, type SortKey } from "@/lib/monitor";
import { cn } from "@/lib/utils";

/** the chosen day's answer, or its loading / error: never the previous day's values meanwhile */
function useDaily(day: number) {
  const key = dayKey(day);
  const [state, setState] = useState<{ key: string; data?: MonitorDaily; error?: string }>({ key });
  useEffect(() => {
    let live = true;
    setState({ key });
    apiGet<MonitorDaily>(`monitor/daily?day=${key}`).then(
      (data) => live && setState({ key, data }),
      (e) => live && setState({ key, error: errorMessage(e) }),
    );
    return () => {
      live = false;
    };
  }, [key]);
  return state.key === key ? state : { key };
}

/** a value with its unit and a line under it; «–» with the reason when there is none */
function Value({ main, unit, sub, big }: { main: string | null; unit?: string; sub: ReactNode; big?: boolean }) {
  return (
    <div className="min-w-0">
      <div className={cn("tabular-nums", big ? "text-lg font-semibold" : "text-sm font-medium")}>
        {main ?? "–"}
        {main != null && unit && <span className="text-muted-foreground ml-1 text-xs font-normal">{unit}</span>}
      </div>
      <div className="text-muted-foreground truncate text-xs">{sub}</div>
    </div>
  );
}

type Sort = { key: SortKey; dir: "asc" | "desc" };

function SortHeader({ label, k, sort, onSort, className }: { label: string; k: SortKey; sort: Sort; onSort: (k: SortKey) => void; className?: string }) {
  const active = sort.key === k;
  return (
    <th scope="col" aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"} className={cn("px-3 py-2 text-left align-bottom text-xs font-medium", className)}>
      <button onClick={() => onSort(k)} className={cn("hover:text-foreground inline-flex items-center gap-1 text-left", active ? "text-foreground" : "text-muted-foreground")}>
        {label}
        {active && (sort.dir === "asc" ? <ArrowUpIcon className="text-primary size-3.5 shrink-0" /> : <ArrowDownIcon className="text-primary size-3.5 shrink-0" />)}
      </button>
    </th>
  );
}

function MonitorTable({ rows, sort, onSort, isToday, now }: { rows: MonitorEntry[]; sort: Sort; onSort: (k: SortKey) => void; isToday: boolean; now: number }) {
  const w = dayWords(isToday);
  const group = "border-l px-3 pt-3 pb-1 text-center text-xs font-semibold";
  return (
    <div className="bg-card overflow-hidden rounded-xl border">
      <table className="w-full border-collapse text-sm">
        <thead className="bg-muted/40 border-b">
          <tr>
            <SortHeader label="Partecipante" k="code" sort={sort} onSort={onSort} className="w-36 align-middle" />
            <th scope="colgroup" colSpan={3} className={group}>
              Pressione
            </th>
            <th scope="colgroup" colSpan={2} className={group}>
              Battito
            </th>
            <SortHeader label="Ultimi dati ricevuti" k="lastUpload" sort={sort} onSort={onSort} className="border-l align-middle" />
          </tr>
          <tr className="border-t">
            <th className="sr-only">Partecipante</th>
            <SortHeader label="Ultima misura" k="bpLast" sort={sort} onSort={onSort} className="border-l" />
            <SortHeader label="Media del giorno" k="bpDay" sort={sort} onSort={onSort} />
            <SortHeader label="Media ultimi 7 giorni" k="bpWeek" sort={sort} onSort={onSort} />
            <SortHeader label="Medio del giorno (min · max)" k="hrDay" sort={sort} onSort={onSort} className="border-l" />
            <SortHeader label="Media ultimi 7 giorni" k="hrWeek" sort={sort} onSort={onSort} />
            <th className="sr-only">Ultimi dati ricevuti</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((e) => {
            const bp = e.bloodPressure;
            const hr = e.heartRate;
            return (
              <tr key={e.code}>
                <th scope="row" className="px-3 py-3 text-left font-mono font-semibold">
                  {e.code}
                </th>
                <td className="border-l px-3 py-3">
                  <Value big main={bp.last && pressure(bp.last)} unit="mmHg" sub={bp.last ? timeOnDay(bp.last.at, isToday) : `nessuna misura ${w}`} />
                </td>
                <td className="px-3 py-3">
                  <Value main={bp.day && pressure(bp.day)} unit="mmHg" sub={bp.day ? `${bp.day.count} ${bp.day.count === 1 ? "misura" : "misure"} ${w}` : `nessuna misura ${w}`} />
                </td>
                <td className="px-3 py-3">
                  <Value main={bp.week && pressure(bp.week)} unit="mmHg" sub={bp.week ? daysWith(bp.week.days) : "nessuna misura in 7 giorni"} />
                </td>
                <td className="border-l px-3 py-3">
                  <Value big main={hr.day && fmtInt(hr.day.avg)} unit="bpm" sub={hr.day ? `min ${fmtInt(hr.day.min)} · max ${fmtInt(hr.day.max)}` : `nessuna misura ${w}`} />
                </td>
                <td className="px-3 py-3">
                  <Value main={hr.week && fmtInt(hr.week.avg)} unit="bpm" sub={hr.week ? daysWith(hr.week.days) : "nessuna misura in 7 giorni"} />
                </td>
                <td className="border-l px-3 py-3 tabular-nums">{receivedLabel(e.lastUploadAt, now)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function MonitorCard({ e, isToday, now }: { e: MonitorEntry; isToday: boolean; now: number }) {
  const bp = e.bloodPressure;
  const hr = e.heartRate;
  const w = dayWords(isToday);
  const title = isToday ? "oggi" : "del giorno";
  return (
    <li className="bg-card rounded-xl border p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-mono font-semibold">{e.code}</h2>
        <span className="text-muted-foreground truncate text-xs">ultimi dati: {receivedLabel(e.lastUploadAt, now)}</span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="bg-muted/40 min-w-0 rounded-lg border px-3 py-2.5">
          <div className="text-muted-foreground text-xs font-medium">Pressione {title}</div>
          <Value
            big
            main={bp.last && pressure(bp.last)}
            unit="mmHg"
            sub={
              bp.last ? (
                <>
                  <span className="block whitespace-normal">ultima misura, {timeOnDay(bp.last.at, isToday)}</span>
                  {bp.day && <span className="block">media {isToday ? "di oggi" : "del giorno"} {pressure(bp.day)}</span>}
                </>
              ) : (
                `nessuna misura ${w}`
              )
            }
          />
        </div>
        <div className="bg-muted/40 min-w-0 rounded-lg border px-3 py-2.5">
          <div className="text-muted-foreground text-xs font-medium">Battito {title}</div>
          <Value
            big
            main={hr.day && fmtInt(hr.day.avg)}
            unit="bpm"
            sub={
              hr.day ? (
                <>
                  <span className="block">media {isToday ? "di oggi" : "del giorno"}</span>
                  <span className="block">
                    min {fmtInt(hr.day.min)} · max {fmtInt(hr.day.max)}
                  </span>
                </>
              ) : (
                `nessuna misura ${w}`
              )
            }
          />
        </div>
      </div>
      <div className="mt-3 border-t pt-3 text-sm">
        <div className="font-medium">Ultimi 7 giorni</div>
        <div className="text-muted-foreground">
          pressione media {bp.week ? `${pressure(bp.week)} mmHg` : "–"} · battito medio {hr.week ? `${fmtInt(hr.week.avg)} bpm` : "–"}
        </div>
      </div>
    </li>
  );
}

export function MonitorPage() {
  const today = startOfDay(Date.now() / 1000);
  const [day, setDay] = useState(today);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>({ key: "code", dir: "asc" });
  const state = useDaily(day);
  const isToday = day === today;
  const now = Date.now();
  const onSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));

  const all = state.data?.participants;
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sortEntries((all ?? []).filter((e) => !q || e.code.toLowerCase().includes(q)), sort.key, sort.dir);
  }, [all, query, sort]);
  const count = all && `${all.length} ${all.length === 1 ? "partecipante" : "partecipanti"} · ${all.filter(hasDayData).length} con dati ${isToday ? "oggi" : "nel giorno scelto"}`;

  return (
    <>
      <PageHeader title="Monitoraggio" subtitle="Pressione e battito di tutti i partecipanti" wide />
      <PageBody wide>
        <p className="bg-muted/40 text-muted-foreground flex items-start gap-2 rounded-xl border px-4 py-3 text-sm">
          <InfoIcon className="mt-0.5 size-4 shrink-0" />
          Ogni accesso a questa pagina viene registrato nel registro.
        </p>
        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          {/* wide enough for «Venerdì 13 novembre 2026» and the «Oggi» button */}
          <div className="md:w-[26rem] md:shrink-0">
            <DateNav day={day} onChange={setDay} />
          </div>
          <div className="relative md:w-64">
            <SearchIcon className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cerca codice…" className="pl-9" aria-label="Cerca codice" />
          </div>
          <div className="text-muted-foreground text-sm md:ml-auto" aria-live="polite">
            {count ?? " "}
          </div>
        </div>

        {state.error ? (
          <Alert variant="destructive">
            <AlertDescription>{state.error}</AlertDescription>
          </Alert>
        ) : !all ? (
          <div className="text-muted-foreground flex items-center justify-center gap-2 py-16 text-sm" role="status">
            <Loader2Icon className="size-4 animate-spin" /> Caricamento dei dati del giorno…
          </div>
        ) : !rows.length ? (
          <p className="text-muted-foreground py-10 text-center text-sm">{all.length ? "Nessun partecipante corrisponde alla ricerca." : "Il database dello studio non ha ancora partecipanti."}</p>
        ) : (
          <>
            <div className="hidden xl:block">
              <MonitorTable rows={rows} sort={sort} onSort={onSort} isToday={isToday} now={now} />
            </div>
            <ul className="grid gap-3 md:grid-cols-2 xl:hidden">
              {rows.map((e) => (
                <MonitorCard key={e.code} e={e} isToday={isToday} now={now} />
              ))}
            </ul>
            <p className="text-muted-foreground text-xs">«Media ultimi 7 giorni»: i 7 giorni fino al giorno scelto, compreso.</p>
          </>
        )}
      </PageBody>
    </>
  );
}
