/**
 * Administrator accounts are managed only from the server's command line, never from the web:
 *   npm run admin:create -- <nome> [--permessi gestione,monitoraggio]
 *                                           a new administrator; without --permessi every
 *                                           permission of the app (HeartBridge: gestione account
 *                                           and monitoraggio; LifeBridge: gestione account)
 *   npm run admin:reset-password -- <nome>  a new temporary password (any account)
 *   npm run admin:accept-source             the accounts database accepts the data source now
 *                                           configured (the same data moved elsewhere)
 * The first two print a temporary password once (it must be changed at the first login). Every
 * command records the action in audit_log with the author "cli:<operating system user>". They read
 * APP / AUTH_DB / DATA_* from the environment or the .env file at the repository root, like the
 * server; they can run while the server is running (the accounts database is in WAL mode).
 */
import { existsSync } from "node:fs";
import { userInfo } from "node:os";
import { resolve } from "node:path";
import { hashPassword, temporaryPassword } from "./auth/passwords";
import { AuthStore, USERNAME_RE, defaultPermissions, normalizeUsername, type Permissions } from "./auth/store";
import { ConfigError, loadAuthConfig } from "./config";

export interface CliIo {
  out: (line: string) => void;
  err: (line: string) => void;
}

/** the author recorded in audit_log for commands run on the server */
export function cliActor() {
  let user = "sconosciuto";
  try {
    user = userInfo().username || user;
  } catch {
    /* no user information (some containers) */
  }
  return { id: null, username: `cli:${user}` };
}

const USAGE = "Uso: npm run admin:create -- <nome> [--permessi gestione,monitoraggio]  |  npm run admin:reset-password -- <nome>  |  npm run admin:accept-source";

/** the permissions' names on the command line and in the messages */
const PERMISSION_WORDS = { gestione: "accounts", monitoraggio: "monitor" } as const;
export const describePermissions = (p: Permissions) => [p.accounts && "gestione account", p.monitor && "monitoraggio"].filter(Boolean).join(" e ") || "nessuno";

/** --permessi gestione,monitoraggio (or --permessi=...): null when absent, an error message when wrong */
function permissionsArg(rest: string[], app: string): Permissions | null | string {
  if (!rest.length) return null;
  const value = rest[0].startsWith("--permessi=") && rest.length === 1 ? rest[0].slice("--permessi=".length) : rest[0] === "--permessi" && rest.length === 2 ? rest[1] : undefined;
  if (value === undefined) return USAGE;
  const p: Permissions = { accounts: false, monitor: false };
  for (const w of value.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean)) {
    const k = PERMISSION_WORDS[w as keyof typeof PERMISSION_WORDS];
    if (!k) return `Permesso sconosciuto «${w}»: i permessi sono gestione e monitoraggio.`;
    p[k] = true;
  }
  if (!p.accounts && !p.monitor) return "Indica almeno un permesso: gestione, monitoraggio o tutti e due.";
  if (p.monitor && app !== "heartbridge") return "Il monitoraggio esiste solo in HeartBridge.";
  return p;
}

/** Runs one command; returns the process exit code. */
export async function runAdminCommand(args: string[], env: NodeJS.ProcessEnv, baseDir: string, io: CliIo, now: () => number = Date.now): Promise<number> {
  const [command, rawName, ...rest] = args;
  const named = ["create", "reset-password"].includes(command);
  // only admin:create takes more (--permessi)
  if (!command || (rest.length && command !== "create") || (named ? !rawName : command !== "accept-source" || rawName)) {
    io.err(USAGE);
    return 2;
  }
  let cfg;
  try {
    cfg = loadAuthConfig(env, baseDir);
  } catch (e) {
    if (e instanceof ConfigError) {
      io.err(`Configurazione non valida: ${e.message}`);
      return 2;
    }
    throw e;
  }
  const perms = command === "create" ? permissionsArg(rest, cfg.app) : null;
  if (typeof perms === "string") {
    io.err(perms);
    return 2;
  }
  const auth = new AuthStore(cfg.authDb, cfg.sessionIdleMs, now, { app: cfg.app });
  try {
    const actor = cliActor();
    if (command === "accept-source") {
      const before = auth.source();
      if (before?.fingerprint === cfg.source.fingerprint) {
        io.out(`Il database degli account (${cfg.authDb}) è già legato a questa sorgente: ${cfg.source.description}.`);
        return 0;
      }
      auth.acceptSource(cfg.source, actor);
      io.out(`Database degli account: ${cfg.authDb}`);
      io.out(`Sorgente precedente: ${before?.description ?? "nessuna"}`);
      io.out(`Sorgente accettata: ${cfg.source.description}`);
      io.out("Al prossimo uso ogni account viene controllato sui nuovi dati: quelli con numero e codice corrispondenti tornano attivi da soli, gli altri restano «da verificare».");
      return 0;
    }
    const username = normalizeUsername(rawName);
    const temp = temporaryPassword();
    const existing = auth.credentials(username);
    if (command === "create") {
      if (!USERNAME_RE.test(username)) {
        io.err("Il nome deve avere 3–40 caratteri: lettere minuscole, cifre, punto, trattino o trattino basso.");
        return 1;
      }
      if (existing) {
        io.err(`Esiste già un account «${username}». Per una nuova password: npm run admin:reset-password -- ${username}`);
        return 1;
      }
      const permissions = perms ?? defaultPermissions(cfg.app);
      const account = auth.create({ username, passwordHash: await hashPassword(temp), role: "admin", participant: null, mustChangePassword: true, permissions });
      auth.audit(actor, "account_created", account, `permessi: ${describePermissions(permissions)}`);
      io.out(`Amministratore «${account.username}» creato (database degli account: ${cfg.authDb}).`);
      io.out(`Permessi: ${describePermissions(permissions)}.`);
    } else {
      if (!existing) {
        io.err(`Nessun account «${username}» in ${cfg.authDb}.`);
        return 1;
      }
      const account = auth.get(existing.id)!;
      auth.setPassword(account.id, await hashPassword(temp), true);
      auth.endSessionsOf(account.id);
      auth.audit(actor, "password_reset", account);
      io.out(`Password di «${account.username}» (${account.role === "admin" ? "amministratore" : "partecipante"}) reimpostata; le sessioni aperte sono state chiuse.`);
      if (account.disabled) io.out("Attenzione: l'account è disattivato. Riattivalo dall'area amministratore per poter accedere.");
    }
    io.out(`Password temporanea: ${temp}`);
    io.out("Viene mostrata solo ora. Al primo accesso andrà cambiata.");
    return 0;
  } finally {
    auth.close();
  }
}

// run directly (npm run admin:..., or node dist/admin.js after the build): the same .env and base folder as the server
if (process.argv[1] && /admin(-cli)?\.[cm]?[jt]s$/.test(process.argv[1])) {
  const base = process.env.INIT_CWD ?? process.cwd();
  const envFile = resolve(base, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const code = await runAdminCommand(process.argv.slice(2), process.env, base, { out: (l) => console.log(l), err: (l) => console.error(l) });
  process.exit(code);
}
