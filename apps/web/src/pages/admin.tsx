/**
 * The administrator's area, by permission (the server decides them, /api/auth/me):
 *  - Monitoraggio («monitoraggio», HeartBridge only): pages/monitor.tsx;
 *  - Partecipanti e account («gestione account»): the participants of the research database (code,
 *    devices, last measurement and upload: no health data) and their accounts. An account whose
 *    participant id and code no longer go together in the data is «da verificare»: «Ricollega a
 *    [codice]» when the code has a new id (one click, in the log), blocked when the code is gone;
 *    accounts made before the codes were kept are «da ricreare»;
 *  - Registro («gestione account»): the administrators' actions and the looks at the monitoring.
 * The data copy's state is the line at the bottom of the menu («Dati aggiornati alle 11:05», with
 * the details a click away; well visible when the last update failed); on the phone it is «Dati»
 * in the bar at the bottom, with the password change and the logout.
 */
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  ActivityIcon,
  CheckIcon,
  CopyIcon,
  DatabaseIcon,
  KeyRoundIcon,
  Link2Icon,
  Loader2Icon,
  LogOutIcon,
  RefreshCwIcon,
  ScrollTextIcon,
  SearchIcon,
  TriangleAlertIcon,
  UserPlusIcon,
  UserRoundCheckIcon,
  UserRoundXIcon,
  UsersIcon,
} from "lucide-react";
import { fmtDateTime, fmtDayMonth, fmtTime } from "@bridge/core/format";
import { startOfDay } from "@bridge/core/time-zone";
import { useAuth, useMe } from "@/auth";
import { PageBody, PageHeader } from "@/components/page";
import { SourceLink } from "@/components/source-link";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/sonner";
import { apiGet, apiPost, errorMessage } from "@/lib/api";
import { navigate, usePath } from "@/lib/router";
import { cn } from "@/lib/utils";
import { ChangePasswordForm } from "@/pages/change-password";
import { MonitorPage } from "@/pages/monitor";

interface AdminAccount {
  id: number;
  username: string;
  participantId: number | null;
  participantCode: string | null;
  linkState: "ok" | "review" | "recreate";
  /** relink: the code has another id in the data; missing: the code is gone; recreate: no code kept */
  problem: "relink" | "missing" | "recreate" | null;
  /** the id the code has now (problem relink) */
  relinkTo?: number;
  disabled: boolean;
  mustChangePassword: boolean;
  createdAt: number;
  lastLoginAt: number | null;
}
type Device = Record<string, string | number | null>;
interface Participant {
  id: number;
  code: string;
  createdAt: number;
  devices: Device[];
  lastMeasurementAt: number | null;
  lastUploadAt: number | null;
  suggestedUsername: string;
  account: AdminAccount | null;
}
interface Status {
  app: { id: string; label: string };
  data: { mode: "file" | "backup"; takenAt: number | null; lastAttemptAt: number | null; lastError: string | null; refreshing: boolean };
  accounts: { participants: number; admins: number; review: number; recreate: number };
  /** the data source the accounts belong to */
  source: string;
}
interface AuditEntry {
  id: number;
  at: number;
  actorUsername: string;
  action: "account_created" | "password_reset" | "account_disabled" | "account_enabled" | "account_flagged" | "account_restored" | "account_relinked" | "source_accepted" | "monitor_viewed";
  targetUsername: string | null;
  /** what changed, in words (e.g. "codice SYN-G01: numero 1 → 8") */
  detail: string | null;
}

const ACTION_LABEL: Record<AuditEntry["action"], string> = {
  account_created: "ha creato l'account",
  password_reset: "ha reimpostato la password di",
  account_disabled: "ha disattivato",
  account_enabled: "ha riattivato",
  account_flagged: "ha segnato da verificare l'account",
  account_restored: "ha riattivato (numero e codice di nuovo corrispondenti) l'account",
  account_relinked: "ha ricollegato l'account",
  source_accepted: "ha accettato una nuova sorgente dati",
  monitor_viewed: "ha consultato il monitoraggio",
};

/** «giorno 2026-11-30» (the monitoring's line in the log) in words: «giorno 30 nov 2026» */
const detailLabel = (e: AuditEntry) => {
  const day = e.action === "monitor_viewed" && /^giorno (\d{4})-(\d{2})-(\d{2})$/.exec(e.detail ?? "");
  return day ? `giorno ${Number(day[3])}/${Number(day[2])}/${day[1]}` : e.detail;
};

/** actions run with npm run admin:... on the server are recorded as "cli:<system user>"; the server's own as "sistema" */
const actorLabel = (u: string) => (u.startsWith("cli:") ? `Comando sul server (${u.slice(4)})` : u === "sistema" ? "Il server" : u);

/** server times are in milliseconds */
const when = (ms: number | null) => (ms == null ? "–" : fmtDateTime(ms / 1000));
const deviceLabel = (d: Device) => [d.name, d.model ? `modello ${d.model}` : null, d.firmware_version ? `firmware ${d.firmware_version}` : null].filter(Boolean).join(" · ");

function AccountBadge({ a }: { a: AdminAccount }) {
  if (a.problem === "recreate") return <Badge variant="destructive">Da ricreare</Badge>;
  if (a.problem) return <Badge variant="destructive">Da verificare</Badge>;
  if (a.disabled) return <Badge variant="destructive">Disattivato</Badge>;
  if (a.mustChangePassword) return <Badge variant="outline">In attesa del primo accesso</Badge>;
  return <Badge variant="secondary">Attivo</Badge>;
}

/** Shown once, right after creation or reset: the server never gives it again. */
function TemporaryPasswordDialog({ shown, onClose }: { shown: { username: string; password: string; created: boolean } | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [shown]);
  const copy = async () => {
    if (!shown) return;
    try {
      await navigator.clipboard.writeText(shown.password);
      setCopied(true);
    } catch {
      toast.error("Copia non riuscita: seleziona la password e copiala a mano.");
    }
  };
  return (
    <Dialog open={!!shown} onOpenChange={(o) => !o && onClose()}>
      <DialogContent onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{shown?.created ? "Account creato" : "Password reimpostata"}</DialogTitle>
          <DialogDescription>Consegna queste credenziali al partecipante. Al primo accesso dovrà scegliere una password sua.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="bg-muted rounded-lg p-3 text-sm">
            <div className="text-muted-foreground text-xs">Nome utente</div>
            <div className="font-mono text-base font-semibold select-all">{shown?.username}</div>
            <div className="text-muted-foreground mt-2 text-xs">Password temporanea</div>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1 font-mono text-lg font-semibold tracking-wider break-all select-all">{shown?.password}</div>
              <Button size="sm" variant="outline" onClick={() => void copy()}>
                {copied ? <CheckIcon /> : <CopyIcon />} {copied ? "Copiata" : "Copia"}
              </Button>
            </div>
          </div>
          <Alert>
            <AlertDescription>Annotala ora: non verrà più mostrata. Se va persa, reimposta di nuovo la password.</AlertDescription>
          </Alert>
        </div>
        <DialogFooter>
          <Button onClick={onClose}>Ho annotato la password</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CreateAccountDialog({ participant, onClose, onCreated }: { participant: Participant | null; onClose: () => void; onCreated: (username: string, password: string) => void }) {
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setUsername(participant?.suggestedUsername ?? "");
    setError(null);
  }, [participant]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!participant) return;
    setBusy(true);
    setError(null);
    try {
      // id AND code: the server refuses if the data changed since this list was loaded
      const r = await apiPost<{ account: AdminAccount; temporaryPassword: string }>("admin/accounts", { participantId: participant.id, code: participant.code, username });
      onCreated(r.account.username, r.temporaryPassword);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={!!participant} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Crea un account per {participant?.code}</DialogTitle>
            <DialogDescription>Il partecipante vedrà solo i propri dati. Riceverai una password temporanea da consegnargli.</DialogDescription>
          </DialogHeader>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <div className="space-y-2">
            <Label htmlFor="new-username">Nome utente</Label>
            <Input id="new-username" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
            <p className="text-muted-foreground text-xs">3–40 caratteri: lettere minuscole, cifre, punto, trattino o trattino basso.</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Annulla
            </Button>
            <Button type="submit" disabled={busy || !username}>
              {busy ? <Loader2Icon className="animate-spin" /> : <UserPlusIcon />} Crea account
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Confirm = { kind: "reset" | "disable" | "enable" | "relink"; participant: Participant };

const CONFIRM_TEXT: Record<Confirm["kind"], { title: (u: string, code: string) => string; body: string; button: string }> = {
  relink: {
    title: (u, code) => `Ricollegare ${u} a ${code}?`,
    body: "Nei dati dello studio questo codice ha ora un altro numero (database del server ricreato o ripristinato). Controlla che sia la stessa persona: l'account vedrà i dati del partecipante con questo codice. Il partecipante viene disconnesso e la copia sul suo dispositivo verrà scaricata di nuovo. L'azione resta nel registro.",
    button: "Ricollega",
  },
  reset: {
    title: (u) => `Reimpostare la password di ${u}?`,
    body: "La password attuale smette di funzionare e il partecipante viene disconnesso da tutti i dispositivi. Riceverai una nuova password temporanea.",
    button: "Reimposta password",
  },
  disable: {
    title: (u) => `Disattivare ${u}?`,
    body: "Il partecipante viene disconnesso subito e non può più accedere finché non riattivi l'account. I suoi dati sul server non cambiano.",
    button: "Disattiva",
  },
  enable: { title: (u) => `Riattivare ${u}?`, body: "Il partecipante potrà di nuovo accedere con la sua password.", button: "Riattiva" },
};

function ConfirmDialog({ confirm, onClose, onDone }: { confirm: Confirm | null; onClose: () => void; onDone: (r: { account: AdminAccount; temporaryPassword?: string }, kind: Confirm["kind"]) => void }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (!confirm?.participant.account) return;
    setBusy(true);
    try {
      const path = { reset: "reset-password", disable: "disable", enable: "enable", relink: "relink" }[confirm.kind];
      // relink: to the id and code shown, nothing else
      const body = confirm.kind === "relink" ? { participantId: confirm.participant.id, code: confirm.participant.code } : undefined;
      onDone(await apiPost(`admin/accounts/${confirm.participant.account.id}/${path}`, body), confirm.kind);
    } catch (err) {
      toast.error(errorMessage(err));
      onClose();
    } finally {
      setBusy(false);
    }
  };
  const t = confirm && CONFIRM_TEXT[confirm.kind];
  return (
    <Dialog open={!!confirm} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t?.title(confirm!.participant.account?.username ?? "", confirm!.participant.code)}</DialogTitle>
          <DialogDescription>{t?.body}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Annulla
          </Button>
          <Button variant={confirm?.kind === "disable" ? "destructive" : "default"} onClick={() => void run()} disabled={busy}>
            {busy && <Loader2Icon className="animate-spin" />} {t?.button}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-muted-foreground text-xs">{label}</div>
      <div className="truncate text-sm">{children}</div>
    </div>
  );
}

function ParticipantItem({ p, onCreate, onConfirm }: { p: Participant; onCreate: () => void; onConfirm: (kind: Confirm["kind"]) => void }) {
  const a = p.account;
  return (
    <li className="grid gap-3 py-4 md:grid-cols-[9rem_1fr_1fr_1fr_auto] md:items-center">
      <div className="flex items-center justify-between gap-2 md:block">
        <div className="font-mono font-semibold">{p.code}</div>
        <div className="md:mt-1">{a ? <AccountBadge a={a} /> : <Badge variant="outline">Senza account</Badge>}</div>
      </div>
      {a?.problem === "relink" && (
        <Alert variant="destructive" className="md:order-last md:col-span-5">
          <TriangleAlertIcon />
          <AlertTitle className="line-clamp-none">Account da verificare: nessun dato finché non lo ricolleghi</AlertTitle>
          <AlertDescription>
            <p>
              L'account {a.username} era legato al numero {a.participantId}; nei dati il codice {p.code} ha ora il numero {p.id}.
            </p>
            <Button size="sm" variant="outline" className="mt-2" onClick={() => onConfirm("relink")}>
              <Link2Icon /> Ricollega a {p.code}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <Field label={p.devices.length === 1 ? "Dispositivo" : `Dispositivi (${p.devices.length})`}>
        {p.devices.length ? p.devices.map((d) => <div key={String(d.id)} className="truncate">{deviceLabel(d)}</div>) : "Nessuno"}
      </Field>
      <div className="grid grid-cols-2 gap-3 md:contents">
        <Field label="Ultima misura">{when(p.lastMeasurementAt)}</Field>
        <Field label="Ultimo caricamento">{when(p.lastUploadAt)}</Field>
      </div>
      <div className="flex flex-wrap items-center gap-2 md:justify-end">
        {a ? (
          <>
            <div className="text-muted-foreground mr-auto text-xs md:mr-2 md:text-right">
              <span className="text-foreground font-medium">{a.username}</span>
              <br />
              {a.lastLoginAt ? `ultimo accesso ${when(a.lastLoginAt)}` : "mai entrato"}
            </div>
            <Button size="sm" variant="outline" onClick={() => onConfirm("reset")} aria-label={`Reimposta la password di ${a.username}`}>
              <KeyRoundIcon /> Password
            </Button>
            {a.disabled ? (
              <Button size="sm" variant="outline" onClick={() => onConfirm("enable")}>
                <UserRoundCheckIcon /> Riattiva
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={() => onConfirm("disable")}>
                <UserRoundXIcon /> Disattiva
              </Button>
            )}
          </>
        ) : (
          <Button size="sm" onClick={onCreate}>
            <UserPlusIcon /> Crea account
          </Button>
        )}
      </div>
    </li>
  );
}

/** Accounts not shown next to a participant: the code is gone (blocked) or was never kept (to recreate). */
function OrphanAccounts({ accounts }: { accounts: AdminAccount[] }) {
  if (!accounts.length) return null;
  return (
    <Alert variant="destructive" className="mb-3">
      <TriangleAlertIcon />
      <AlertTitle className="line-clamp-none">{accounts.length === 1 ? "Un account non corrisponde a nessun partecipante" : `${accounts.length} account non corrispondono a nessun partecipante`}</AlertTitle>
      <AlertDescription>
        <ul className="mt-1 space-y-1">
          {accounts.map((a) => (
            <li key={a.id}>
              <span className="font-medium">{a.username}</span>:{" "}
              {a.problem === "recreate"
                ? "da ricreare, è stato creato prima che si salvasse il codice del partecipante. Non vede nessun dato."
                : `bloccato, il codice ${a.participantCode} non è più nei dati dello studio. Non vede nessun dato.`}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

type Permissions = { accounts: boolean; monitor: boolean };

/** «Amministratore · medico» with both permissions; «Amministratore» or «Medico» with one */
const roleLabel = (p: Permissions) => (p.accounts && p.monitor ? "Amministratore · medico" : p.monitor ? "Medico" : "Amministratore");

/** Partecipanti e account: the participants of the research database and their accounts (no health data). */
function AccountsPage() {
  const [participants, setParticipants] = useState<Participant[] | null>(null);
  const [orphans, setOrphans] = useState<AdminAccount[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState<Participant | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [shown, setShown] = useState<{ username: string; password: string; created: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      const p = await apiGet<{ participants: Participant[]; orphanAccounts: AdminAccount[] }>("admin/participants");
      setParticipants(p.participants);
      setOrphans(p.orphanAccounts);
      setLoadError(null);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (participants ?? []).filter((p) => !q || p.code.toLowerCase().includes(q) || p.account?.username.includes(q));
  }, [participants, query]);
  const withAccount = (participants ?? []).filter((p) => p.account).length;
  const toReview = (participants ?? []).filter((p) => p.account?.problem).length;

  return (
    <>
      <PageHeader
        title="Partecipanti e account"
        subtitle={participants ? `${participants.length} partecipanti · ${withAccount} con account` : "Codici e dispositivi del database dello studio"}
        actions={
          <Button variant="ghost" size="icon" onClick={() => void load()} aria-label="Aggiorna l'elenco">
            <RefreshCwIcon />
          </Button>
        }
      />
      <PageBody>
        <p className="text-muted-foreground text-sm">Codici e dispositivi del database dello studio, con i loro account. Da qui non si vedono i dati sanitari.</p>
        <div className="relative">
          <SearchIcon className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cerca codice o nome utente" className="pl-9" aria-label="Cerca partecipante" />
        </div>
        {loadError && (
          <Alert variant="destructive">
            <AlertDescription>{loadError}</AlertDescription>
          </Alert>
        )}
        <OrphanAccounts accounts={orphans} />
        {toReview > 0 && (
          <Alert variant="destructive">
            <TriangleAlertIcon />
            <AlertTitle>{toReview === 1 ? "Un account da verificare" : `${toReview} account da verificare`}</AlertTitle>
            <AlertDescription>Il numero del partecipante non corrisponde più al suo codice nei dati: l'account non vede nessun dato finché non lo ricolleghi.</AlertDescription>
          </Alert>
        )}
        <Card className="py-2">
          <CardContent>
            {!participants && !loadError && <Loader2Icon className="text-muted-foreground mx-auto my-6 size-5 animate-spin" />}
            {participants && !visible.length && <p className="text-muted-foreground py-6 text-center text-sm">{participants.length ? "Nessun partecipante corrisponde alla ricerca." : "Il database dello studio non ha ancora partecipanti."}</p>}
            <ul className="divide-y">
              {visible.map((p) => (
                <ParticipantItem key={p.id} p={p} onCreate={() => setCreating(p)} onConfirm={(kind) => setConfirm({ kind, participant: p })} />
              ))}
            </ul>
          </CardContent>
        </Card>
      </PageBody>

      <CreateAccountDialog
        participant={creating}
        onClose={() => setCreating(null)}
        onCreated={(username, password) => {
          setCreating(null);
          setShown({ username, password, created: true });
          void load();
        }}
      />
      <ConfirmDialog
        confirm={confirm}
        onClose={() => setConfirm(null)}
        onDone={(r, kind) => {
          setConfirm(null);
          if (kind === "reset" && r.temporaryPassword) setShown({ username: r.account.username, password: r.temporaryPassword, created: false });
          else toast.success(kind === "disable" ? `${r.account.username} disattivato` : kind === "relink" ? `${r.account.username} ricollegato` : `${r.account.username} riattivato`);
          void load();
        }}
      />
      <TemporaryPasswordDialog shown={shown} onClose={() => setShown(null)} />
    </>
  );
}

/** Registro: the administrators' actions and the looks at the monitoring, the last 200. */
function AuditPage() {
  const [audit, setAudit] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setAudit((await apiGet<{ entries: AuditEntry[] }>("admin/audit")).entries);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => void load(), [load]);
  return (
    <>
      <PageHeader
        title="Registro"
        subtitle="Le ultime 200 azioni"
        actions={
          <Button variant="ghost" size="icon" onClick={() => void load()} aria-label="Aggiorna il registro">
            <RefreshCwIcon />
          </Button>
        }
      />
      <PageBody>
        <p className="text-muted-foreground text-sm">
          Account creati, password reimpostate, account disattivati, riattivati, da verificare e ricollegati, sorgenti dei dati accettate e consultazioni del monitoraggio (una riga per persona e giorno ogni 5 minuti).
        </p>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <Card className="py-2">
          <CardContent>
            {!audit && !error && <Loader2Icon className="text-muted-foreground mx-auto my-6 size-5 animate-spin" />}
            {audit && !audit.length && <p className="text-muted-foreground py-6 text-sm">Nessuna azione registrata.</p>}
            {audit && audit.length > 0 && (
              <ul className="divide-y text-sm">
                {audit.map((e) => (
                  <li key={e.id} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:gap-3">
                    <span className="text-muted-foreground shrink-0 tabular-nums sm:w-40">{when(e.at)}</span>
                    <span>
                      <span className="font-medium">{actorLabel(e.actorUsername)}</span> {ACTION_LABEL[e.action]} <span className="font-medium">{e.targetUsername}</span>
                      {e.detail && <span className="text-muted-foreground block text-xs break-words">{detailLabel(e)}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </PageBody>
    </>
  );
}

/** «Dati aggiornati alle 11:05» (today) or «… il 28 nov, 11:05»; none yet: «Dati non ancora disponibili» */
const dataLine = (s: Status | null) => {
  const t = s?.data.takenAt;
  if (!t) return "Dati non ancora disponibili";
  return t / 1000 >= startOfDay(Date.now() / 1000) ? `Dati aggiornati alle ${fmtTime(t / 1000)}` : `Dati aggiornati il ${fmtDayMonth(t / 1000)}, ${fmtTime(t / 1000)}`;
};

/** the data copy's state in detail: when it was taken, the last check, the source, the last error */
function DataDetails({ status, onRefresh }: { status: Status | null; onRefresh: () => void }) {
  return (
    <div className="space-y-3">
      <p className="text-muted-foreground text-sm">
        {status?.data.mode === "backup" ? "Copia scaricata periodicamente dal server dello studio, in sola lettura." : "File locale aperto in sola lettura."}
      </p>
      {status?.data.lastError && (
        <Alert variant="destructive">
          <TriangleAlertIcon />
          <AlertTitle>L'ultimo aggiornamento non è riuscito</AlertTitle>
          <AlertDescription>{status.data.lastError}. Resta in uso la copia precedente.</AlertDescription>
        </Alert>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Copia dei dati del">{when(status?.data.takenAt ?? null)}</Field>
        <Field label="Ultimo controllo">{when(status?.data.lastAttemptAt ?? null)}</Field>
      </div>
      {status?.source && <Field label="Sorgente dei dati">{status.source}</Field>}
      <Button variant="outline" size="sm" onClick={onRefresh}>
        <RefreshCwIcon /> Aggiorna lo stato
      </Button>
    </div>
  );
}

/** the line at the bottom of the menu: the data's state, well visible when the last update failed */
function DataLine({ status, onOpen }: { status: Status | null; onOpen: () => void }) {
  const failed = !!status?.data.lastError;
  return (
    <button
      onClick={onOpen}
      className={cn(
        "flex w-full items-center gap-2 rounded-md text-left text-xs",
        failed ? "bg-destructive/10 text-destructive -mx-2 px-2 py-1.5 font-semibold" : "text-muted-foreground hover:text-foreground",
      )}
      aria-label={`${failed ? "Ultimo aggiornamento non riuscito. " : ""}${dataLine(status)}: dettagli`}
    >
      {failed ? <TriangleAlertIcon className="size-3.5 shrink-0" /> : <span className="bg-steps size-2 shrink-0 rounded-full" />}
      <span className="min-w-0">
        {failed && <span className="block">Ultimo aggiornamento non riuscito</span>}
        <span className={cn("block", failed && "font-normal")}>{dataLine(status)}</span>
      </span>
    </button>
  );
}

export function AdminApp() {
  const me = useMe();
  const { logout } = useAuth();
  const path = usePath().split("?")[0];
  const perms: Permissions = me.account.permissions ?? { accounts: true, monitor: false };
  const [status, setStatus] = useState<Status | null>(null);
  const [dataOpen, setDataOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      setStatus(await apiGet<Status>("admin/status"));
    } catch {
      /* the line keeps the last known state */
    }
  }, []);
  useEffect(() => {
    void loadStatus();
    const id = setInterval(() => void loadStatus(), 60_000);
    return () => clearInterval(id);
  }, [loadStatus]);

  const sections = [
    ...(perms.monitor ? [{ to: "/monitoraggio", label: "Monitoraggio", short: "Monitoraggio", icon: ActivityIcon, page: <MonitorPage /> }] : []),
    ...(perms.accounts
      ? [
          { to: "/account", label: "Partecipanti e account", short: "Account", icon: UsersIcon, page: <AccountsPage /> },
          { to: "/registro", label: "Registro", short: "Registro", icon: ScrollTextIcon, page: <AuditPage /> },
        ]
      : []),
  ];
  const onData = path === "/dati";
  const current = sections.find((x) => path === x.to) ?? sections[0];
  // the phone's bar: the sections and «Dati»
  const bar = [...sections, { to: "/dati", label: "Dati", short: "Dati", icon: DatabaseIcon, page: null }];
  const failed = !!status?.data.lastError;

  return (
    <div className="min-h-dvh md:flex">
      <aside className="bg-card sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r md:flex">
        <div className="px-5 pt-5 pb-5">
          <div className="flex items-center gap-2.5">
            <img src="icon.svg" alt="" className="size-8" />
            <div>
              <div className="leading-tight font-semibold">{me.app.label}</div>
              <div className="text-muted-foreground text-xs">Area amministrazione</div>
            </div>
          </div>
          <Badge variant="outline" className="text-muted-foreground mt-3 font-normal">
            {roleLabel(perms)}
          </Badge>
        </div>
        <nav className="flex flex-1 flex-col gap-1 px-3" aria-label="Sezioni">
          {sections.map((n) => {
            const active = !onData && n === current;
            return (
              <a
                key={n.to}
                href={`#${n.to}`}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                  active ? "bg-accent text-accent-foreground font-semibold shadow-[inset_3px_0_0_var(--primary)]" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground font-medium",
                )}
              >
                <n.icon className="size-4" />
                {n.label}
              </a>
            );
          })}
        </nav>
        <div className="text-muted-foreground space-y-2 border-t px-5 py-4 text-xs">
          <DataLine status={status} onOpen={() => setDataOpen(true)} />
          <button onClick={() => setPasswordOpen(true)} className="hover:text-foreground flex items-center gap-2 font-medium">
            <KeyRoundIcon className="size-3.5" /> Cambia password
          </button>
          <button onClick={() => void logout()} className="hover:text-foreground flex items-center gap-2 font-medium">
            <LogOutIcon className="size-3.5" /> Esci ({me.account.username})
          </button>
          <SourceLink />
        </div>
      </aside>

      {/* the space under the content is the bottom menu's height (index.css --bottom-nav) */}
      <div className="min-w-0 flex-1 pb-[var(--bottom-nav)]">
        {failed && !onData && (
          <button onClick={() => navigate("/dati")} className="bg-destructive/10 text-destructive flex w-full items-center gap-2 border-b px-4 py-2 text-left text-sm font-medium md:hidden">
            <TriangleAlertIcon className="size-4 shrink-0" /> Ultimo aggiornamento dei dati non riuscito
          </button>
        )}
        {onData ? (
          <>
            <PageHeader title="Dati" subtitle={dataLine(status)} />
            <PageBody>
              <Card>
                <CardHeader>
                  <CardTitle>Dati dello studio</CardTitle>
                  <CardDescription>{me.app.label} · {roleLabel(perms)}</CardDescription>
                </CardHeader>
                <CardContent>
                  <DataDetails status={status} onRefresh={() => void loadStatus()} />
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => setPasswordOpen(true)}>
                    <KeyRoundIcon /> Cambia password
                  </Button>
                  <Button variant="outline" onClick={() => void logout()}>
                    <LogOutIcon /> Esci ({me.account.username})
                  </Button>
                </CardContent>
              </Card>
              <SourceLink className="text-muted-foreground px-1 text-sm" />
            </PageBody>
          </>
        ) : current ? (
          <div key={current.to}>{current.page}</div>
        ) : (
          <PageBody>
            <p className="text-muted-foreground py-10 text-center text-sm">Questo account non ha nessun permesso: rivolgiti al responsabile dello studio.</p>
          </PageBody>
        )}
      </div>

      <nav className="bg-card/95 pb-safe fixed inset-x-0 bottom-0 z-40 border-t backdrop-blur md:hidden" aria-label="Sezioni (barra)">
        <div className="grid h-16" style={{ gridTemplateColumns: `repeat(${bar.length}, minmax(0, 1fr))` }}>
          {bar.map((n) => {
            const active = n.to === "/dati" ? onData : !onData && n === current;
            return (
              <button key={n.to} onClick={() => navigate(n.to)} aria-current={active ? "page" : undefined} className="flex min-w-0 flex-col items-center justify-center gap-1 text-[11px] font-medium">
                <span className={cn("relative flex h-7 w-12 items-center justify-center rounded-full transition-colors", active ? "bg-accent text-accent-foreground" : "text-muted-foreground")}>
                  <n.icon className="size-5" />
                  {n.to === "/dati" && failed && <span className="bg-destructive absolute top-0.5 right-2.5 size-2 rounded-full" aria-hidden />}
                </span>
                <span className={cn("max-w-full truncate px-0.5", active ? "text-foreground" : "text-muted-foreground")}>{n.short}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <Dialog open={dataOpen} onOpenChange={setDataOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dati dello studio</DialogTitle>
            <DialogDescription>{dataLine(status)}</DialogDescription>
          </DialogHeader>
          <DataDetails status={status} onRefresh={() => void loadStatus()} />
        </DialogContent>
      </Dialog>
      <Dialog open={passwordOpen} onOpenChange={setPasswordOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cambia la tua password</DialogTitle>
            <DialogDescription>Le altre sessioni aperte con questo account verranno chiuse.</DialogDescription>
          </DialogHeader>
          <ChangePasswordForm
            onDone={() => {
              setPasswordOpen(false);
              toast.success("Password cambiata");
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
