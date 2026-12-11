# LifeBridge e HeartBridge

Due web app che mostrano ai partecipanti di uno studio i dati dei loro dispositivi:

- **LifeBridge**: bracciali Garmin (vívosmart 5), dati nel formato di Gadgetbridge;
- **HeartBridge**: smartwatch Gima, con in più ECG e pressione sanguigna.

Sono lo stesso progetto con due configurazioni. I dati arrivano sui server dello studio dai telefoni dei partecipanti, con app di terzi; queste app li **leggono soltanto**, senza mai scrivere sui server dello studio. Ogni partecipante entra con il proprio account e vede solo i propri dati. Gli amministratori creano gli account; in HeartBridge chi ha il permesso di monitoraggio vede anche i riassunti giornalieri di pressione e battito di tutti.

Non sono dispositivi medici: i valori sono indicativi e le valutazioni dell'ECG sono quelle automatiche dell'orologio.

## Come funziona

```
server dello studio ──GET /admin/backup──▶ copia in sola lettura ──▶ server Node ──/api──▶ browser
(database SQLite)        (ogni ora)          (verificata)           (account,        (copia dei soli
                                                                      isolamento)       propri dati)
```

- Il **server Node** (`packages/server`) scarica periodicamente una copia del database dello studio, la verifica e la apre in sola lettura. Gestisce gli account in un database suo, separato da quello dei dati, e a ogni partecipante manda solo le proprie righe.
- Il **browser** tiene una copia dei dati della persona collegata in SQLite (WebAssembly, OPFS) e calcola grafici e riepiloghi con le stesse funzioni del server (`packages/core`). Allo scollegamento la copia si cancella.
- Il **confronto con gli altri partecipanti** è calcolato sul server: il browser riceve solo mediane, percentili e medie, mai i dati di altri.

I dettagli sono in [docs/architettura.md](docs/architettura.md).

## Requisiti

- **Sviluppo:** Node.js 24 o più recente, npm.
- **Pubblicazione:** Docker con Compose, e un proxy HTTPS davanti ai container. In alternativa Node.js 24 sul server.
- **Browser:** recente, con OPFS. È stato provato con Edge e Chrome su computer e telefono. L'app funziona solo in un contesto sicuro, cioè HTTPS oppure `localhost`. Da un indirizzo di rete in http mostra un avviso e non si apre.

## Avvio in sviluppo

```bash
npm install
npm run gen:synthetic          # data/synthetic-garmin.db e data/synthetic-gima.db (partecipanti inventati)
cp .env.example .env           # poi imposta ADMIN_PASSWORD (almeno 10 caratteri)
npm run dev                    # LifeBridge: http://localhost:5173 (server su :8787)
npm run dev:heartbridge        # HeartBridge: http://localhost:5174 (server su :8788)
```

Entra come `admin` con la password di `.env`. Poi, in «Partecipanti e account», crea l'account di un partecipante (per esempio `SYN-G01`), esci ed entra con l'account appena creato.

`npm run gen:synthetic -- --cohort 100` aggiunge 100 partecipanti con profili diversi: servono per provare il confronto, che richiede almeno 5 altri partecipanti con dati.

**Con una copia dei database reali** (solo sul proprio computer, mai in git):

```bash
# LifeBridge: in .env
DATA_FILE=data/gadgetbridge.db
# HeartBridge: variabile d'ambiente per npm run dev:heartbridge (PowerShell)
$env:HEARTBRIDGE_DATA_FILE = "data/GimaDB.db"; npm run dev:heartbridge
```

I file in `data/` si aprono sempre in sola lettura. Ogni file di dati ha il suo database degli account (`auth/<app>-<nome del file>-auth.db`): account fatti sui dati sintetici non valgono sui dati reali, e viceversa.

## Comandi

| Comando | Cosa fa |
|---|---|
| `npm run dev` / `npm run dev:heartbridge` | server e web app in sviluppo (gli argomenti dopo `--` vanno a Vite) |
| `npm run gen:synthetic` | database sintetici con gli schemi reali (`-- --out <cartella> --cohort <n>`) |
| `npm test` | tutti i test (vitest); falliscono se un file di `data/` cambia |
| `npm run typecheck` | TypeScript su tutti i pacchetti |
| `npm run build` | le due web app (`apps/web/dist`, `apps/web/dist-heartbridge`) e il server (`packages/server/dist`) |
| `npm run admin:create -- <nome> [--permessi gestione,monitoraggio]` | nuovo amministratore, con password temporanea mostrata una volta |
| `npm run admin:reset-password -- <nome>` | nuova password temporanea per qualsiasi account, anche per recuperare un amministratore |
| `npm run admin:accept-source` | il database degli account accetta la sorgente dei dati configurata ora (stessi dati spostati altrove) |
| `npm run measure:compare -- <database>` | tempo e memoria di un calcolo della cache del confronto |

Dopo la build gli stessi comandi per gli amministratori sono `node packages/server/dist/admin.js create|reset-password|accept-source …`. Nel container sono `docker compose exec <app> node packages/server/dist/admin.js …`.

## Variabili d'ambiente

Il server legge la configurazione solo dalle variabili d'ambiente. In sviluppo le legge anche dal file `.env` nella cartella principale, mentre in produzione dai file `deploy/<app>.env`. I percorsi relativi partono dalla cartella principale del progetto (`/app` nel container). Un valore non valido ferma l'avvio con un messaggio chiaro.

**Server e indirizzo**

| Variabile | Predefinito | Significato |
|---|---|---|
| `APP` | `lifebridge` | `lifebridge` (Garmin) o `heartbridge` (Gima) |
| `HOST` | `127.0.0.1`; `0.0.0.0` con `NODE_ENV=production` | indirizzo su cui il server ascolta |
| `PORT` | `8787` | porta del server |
| `NODE_ENV` | — | `production` rende obbligatoria `PUBLIC_ORIGIN`; l'immagine Docker la imposta |
| `PUBLIC_ORIGIN` | `http://localhost:5173` in sviluppo | l'indirizzo da cui si apre l'app (schema, host, porta): l'unica origine accettata per le richieste che modificano dati |
| `TRUST_PROXY` | `false` | `true` dietro un proxy: l'IP del client, per il limite ai tentativi di accesso, è l'ultimo di `X-Forwarded-For` |
| `SECURE_COOKIES` | `true` se `PUBLIC_ORIGIN` è https | cookie di sessione `Secure` con prefisso `__Host-` |
| `WEB_DIR` | `apps/web/dist` (LifeBridge), `apps/web/dist-heartbridge` (HeartBridge) | la web app compilata servita insieme all'API; se manca, il server risponde solo su `/api` |
| `SOURCE_URL` | l'indirizzo di questo repository | dove sta il codice sorgente della versione in uso (licenza AGPL-3.0, vedi sotto) |

**Dati dello studio** (vedi «Dati: modalità file e backup»)

| Variabile | Predefinito | Significato |
|---|---|---|
| `DATA_MODE` | `file` | `file` (una copia locale) o `backup` (copie scaricate dal server dello studio) |
| `DATA_FILE` | — | modalità `file`: il database da aprire in sola lettura |
| `BACKUP_URL` | — | modalità `backup`: l'indirizzo di `GET /admin/backup`, senza credenziali dentro |
| `BACKUP_USERNAME` | — | utente HTTP Basic |
| `BACKUP_PASSWORD` | — | password HTTP Basic |
| `BACKUP_PASSWORD_FILE` | — | in alternativa: un file che contiene la password (Docker secrets) |
| `BACKUP_DIR` | `backup/<app>` | dove si salvano le copie scaricate (si tengono la copia in uso e la precedente) |
| `BACKUP_INTERVAL_MIN` | `60` | ogni quanti minuti si scarica una copia nuova |
| `SYNC_REFRESH_MIN_AGE_MIN` | `5` | «Sincronizza» scarica una copia nuova solo se quella in uso ha più di questi minuti |
| `BACKUP_TIMEOUT_SEC` | `300` | tempo massimo di uno scaricamento |

**Account e sessioni**

| Variabile | Predefinito | Significato |
|---|---|---|
| `AUTH_DB` | `auth/<app>-<nome del file di dati>-auth.db` in modalità `file`, `auth/<app>-auth.db` in modalità `backup` | il database degli account, scritto solo da questo server |
| `ADMIN_USERNAME` | — | primo amministratore, creato all'avvio se non ne esiste nessuno |
| `ADMIN_PASSWORD` | — | la sua password (almeno 10 caratteri), da togliere dopo il primo avvio |
| `ADMIN_PASSWORD_FILE` | — | in alternativa: un file che contiene la password |
| `SESSION_IDLE_DAYS_PARTICIPANT` | `30` | giorni di inattività dopo cui la sessione di un partecipante scade |
| `SESSION_IDLE_HOURS_ADMIN` | `8` | ore di inattività dopo cui la sessione di un amministratore scade |
| `LOGIN_MAX_FAILURES` | `5` | tentativi di accesso sbagliati concessi, per nome utente e per IP |
| `LOGIN_WINDOW_MIN` | `15` | la finestra di quei tentativi, in minuti |

**Regole dello studio**

| Variabile | Predefinito | Significato |
|---|---|---|
| `VALID_DAY_MIN_HOURS` | `12` | ore distinte con battito perché un giorno sia valido (medie, confronto), da 1 a 24 |
| `COMPARE_MIN_PARTICIPANTS` | `5` | numero minimo di altri partecipanti con dati per mostrare il confronto (almeno 5) |

Un segreto si imposta o con la variabile o con `…_FILE`, mai con tutte e due. Le password non compaiono mai nei log né nelle risposte di errore.

**Solo per sviluppo e test:**
- `HEARTBRIDGE_DATA_FILE` è il database di `npm run dev:heartbridge`;
- `API_PORT` è la porta del server per il proxy di Vite;
- `EXPORT_ROWS`, `EXPORT_EXPECTED` e `GB_EXPORT` sono i file di un export reale per i test di verifica, sempre fuori da git.

## Dati: modalità file e backup

- **`file`** apre una copia locale del database. Si usa in sviluppo e per le prove.
- **`backup`** è la modalità per la produzione. Ogni `BACKUP_INTERVAL_MIN` minuti il server scarica una copia coerente del database con `GET /admin/backup` del server dello studio, con HTTP Basic. Poi:
  1. controlla la copia: `PRAGMA quick_check`, `user_version = 1`, le tabelle e le colonne attese;
  2. le dà il nome definitivo con un rename atomico;
  3. comincia a usarla.

  Se lo scaricamento o il controllo falliscono, resta in uso l'ultima copia valida e l'errore compare nello stato dei dati dell'area amministratore. La risposta può essere un file SQLite, anche compresso con gzip.

**Perché non si legge direttamente il database dello studio.** Il server dello studio scrive il suo SQLite in modalità WAL. Un database in WAL scritto da un altro processo non si apre in modo affidabile da una cartella condivisa o montata in sola lettura: servono i file `-wal` e `-shm` e la memoria condivisa tra i processi. Così si rischiano letture incoerenti, o file creati accanto a quelli dello studio. Una copia scaricata e verificata è invece un file fermo e completo.

Il server la apre con `mode=ro&immutable=1`, in sola lettura e con `PRAGMA query_only`. Il server dello studio non viene mai modificato: né il codice, né lo schema, né i dati.

## Account

**Primo amministratore**, in uno dei due modi:
- con `ADMIN_USERNAME` e `ADMIN_PASSWORD`, oppure `ADMIN_PASSWORD_FILE`, al primo avvio. Ha tutti i permessi dell'app. Dopo il primo avvio togli la password dalla configurazione: resta nel database degli account;
- da riga di comando sul server, con `npm run admin:create -- <nome>` (in Docker: `docker compose exec <app> node packages/server/dist/admin.js create <nome>`). La password temporanea viene mostrata una sola volta e va cambiata al primo accesso.

Gli amministratori si creano e si recuperano **solo** dalla riga di comando del server, mai dal web. Ogni azione finisce nel registro (`audit_log`).

**Permessi degli amministratori:**
- **«gestione account»**: partecipanti, account e registro;
- **«monitoraggio»**: solo HeartBridge; i riassunti giornalieri di pressione e battito di tutti i partecipanti, e ogni consultazione resta nel registro.

Si scelgono con `--permessi gestione,monitoraggio`; senza l'opzione l'amministratore li ha tutti.

**Account dei partecipanti**
- Si creano dall'area amministratore: «Partecipanti e account», poi «Crea account» sul codice del partecipante. La password temporanea compare una volta sola: va consegnata al partecipante, che la cambia al primo accesso.
- Dalla stessa pagina si reimposta la password e si disattiva un account.
- Un account è legato al numero **e** al codice del partecipante nei dati dello studio. Se i due non corrispondono più (per esempio un database ricreato), l'account resta bloccato «da verificare» finché un amministratore non lo ricollega con un clic.

**Sorgente dei dati.** Il database degli account è legato alla sorgente dei dati (app, modalità, file o indirizzo), e il server non parte su un'altra. Se gli stessi dati vengono spostati di proposito, `npm run admin:accept-source` registra la sorgente nuova.

## Pubblicazione con Docker

Un'immagine sola contiene le due app; `compose.yaml` ne avvia due servizi, `lifebridge` (porta 8787) e `heartbridge` (porta 8788), ognuno con le sue variabili e i suoi volumi.

1. Prepara la configurazione:

   ```bash
   cp deploy/lifebridge.env.example deploy/lifebridge.env
   cp deploy/heartbridge.env.example deploy/heartbridge.env
   # compila PUBLIC_ORIGIN, BACKUP_URL, BACKUP_USERNAME (e il primo amministratore)
   printf '%s\n' 'password-del-backup-garmin' > deploy/secrets/lifebridge-backup-password.txt
   printf '%s\n' 'password-del-backup-gima'   > deploy/secrets/heartbridge-backup-password.txt
   chmod 600 deploy/secrets/*.txt deploy/*.env
   ```

   Questi file sono esclusi da git. Le password del backup arrivano al container come Docker secrets (`BACKUP_PASSWORD_FILE`), quindi non compaiono tra le sue variabili d'ambiente.

2. Avvia: `docker compose up -d --build`. Lo stato si vede con `docker compose ps` (deve risultare «healthy») e i log con `docker compose logs -f`.
3. Metti davanti un **proxy HTTPS**. Le porte del container sono aperte solo su `127.0.0.1`, e in `deploy/<app>.env` vanno `TRUST_PROXY=true` e `PUBLIC_ORIGIN=https://…`. Per esempio con Caddy, che ottiene da solo i certificati:

   ```
   lifebridge.esempio.it {
       reverse_proxy 127.0.0.1:8787
   }
   heartbridge.esempio.it {
       reverse_proxy 127.0.0.1:8788
   }
   ```

   Con nginx: `proxy_pass http://127.0.0.1:8787;` e `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`.
4. Entra come amministratore, cambia la password se è temporanea e controlla lo stato dei dati: la scritta in fondo al menu, con i dettagli a un clic.

**Il container**
- gira come utente non privilegiato, con il file system in sola lettura;
- scrive solo in due volumi:
  - `<app>-auth`: account, sessioni e registro. **Va salvato con un backup periodico**;
  - `<app>-backup`: le copie scaricate, che il server può sempre riscaricare;
- risponde su `GET /api/health` con `{"status":"ok","app":…,"data":"ready"|"waiting"}`, senza dati e senza accesso.

**Backup degli account** (pochi secondi di interruzione):

```bash
docker compose stop lifebridge
docker run --rm -v bridge_lifebridge-auth:/auth:ro -v "$PWD":/out busybox tar czf /out/lifebridge-auth-$(date +%F).tgz -C /auth .
docker compose start lifebridge
```

**Aggiornamento:** `git pull`, poi `docker compose up -d --build`. I volumi restano.

**Prova in locale sui dati sintetici:**

```bash
npm run gen:synthetic
PROVA_ADMIN_PASSWORD=una-password-lunga docker compose -f compose.file.yaml up -d --build
```

Poi apri http://localhost:8787 e http://localhost:8788 ed entra come `admin`. Con `docker compose -f compose.file.yaml down -v` si cancella tutto, account compresi.

## Sicurezza in breve

- **Password:** salvate con scrypt; quelle temporanee si mostrano una volta e vanno cambiate al primo accesso.
- **Cookie di sessione:** `HttpOnly`, `SameSite=Strict`, `Secure` con https, con scadenza per inattività.
- **Richieste che modificano dati:** solo dall'origine `PUBLIC_ORIGIN` e con il token CSRF della sessione.
- **Tentativi di accesso:** limitati per nome utente e per IP.
- **Isolamento:** il partecipante è sempre quello della sessione, e nessuna richiesta accetta il numero di un partecipante dal browser. I test `packages/server/tests/isolation.test.ts` dimostrano che nessuno ottiene righe di altri.
- **Pagine:** solo da questo indirizzo (`Content-Security-Policy`), mai dentro un'altra pagina, HSTS con https. L'API non finisce mai nella cache del browser.

## Test

`npm test` esegue tutti i test. I database sintetici si generano nei test stessi.

Alcuni test usano dati reali e **si saltano** se i file mancano, sempre fuori da git:
- `data/GimaDB.db`;
- un export di Gadgetbridge (`GB_EXPORT`);
- le righe e i valori attesi di un export (`data/export-device4.json`, `data/export-expected.json`).

Un controllo fa fallire la suite se un file di `data/` cambia durante i test.

Prima di ogni rilascio:
1. `npm run typecheck`, `npm test` e `npm run build`;
2. tutte le pagine di entrambe le app a 390 px (telefono) e su computer, in tema chiaro e scuro: accesso, Home, Grafici (Giorno, Settimana, Mese e Confronta), Dispositivi, Impostazioni, area amministratore (Monitoraggio in HeartBridge).

GitHub Actions (`.github/workflows/ci.yml`) esegue typecheck, test, build e build dell'immagine a ogni push.

## Per chi continua il progetto

Da leggere in quest'ordine:

1. [docs/architettura.md](docs/architettura.md): come sono fatte le due app, chi fa cosa, e una sezione «Come fare…» per i cambiamenti più probabili, cioè una metrica, un dispositivo o una terza app, un permesso, una soglia;
2. [docs/decisioni.md](docs/decisioni.md): le decisioni prese e il loro motivo;
3. [docs/problemi-aperti.md](docs/problemi-aperti.md): le domande ancora aperte per il professore e per il gestore del server, e le proposte;
4. [CLAUDE.md](CLAUDE.md): le regole di lavoro e la mappa del codice, utili anche senza un assistente.

Il piano originale è in [docs/piano-multiutente.md](docs/piano-multiutente.md), lo stato alla consegna in [docs/stato-lavori.md](docs/stato-lavori.md).

Regole da non rompere:
- i database dello studio si aprono solo in sola lettura;
- **nessun dato reale in git**: il repository è pubblico, e vale anche per i commit intermedi;
- test, typecheck e build devono passare prima di ogni commit.

I rami:
- `main` è il progetto;
- `legacy-bluetooth` è la vecchia app che si collegava al bracciale via Bluetooth, conservata e non più sviluppata.

## Licenza

**AGPL-3.0-or-later** (file `LICENSE`). Il progetto contiene codice derivato da [Gadgetbridge](https://codeberg.org/Freeyourgadget/Gadgetbridge), che ha la stessa licenza.

Cosa comporta, in pratica:

- **Codice sorgente per chi usa l'app.** Chiunque usi l'app attraverso la rete, partecipanti e amministratori compresi, ha diritto al codice sorgente della versione che sta usando. Per questo l'app mostra il link «Codice sorgente» nella pagina di accesso, nelle Impostazioni e nell'area amministratore.
- **Versione modificata.** Chi pubblica una versione modificata, anche solo per uso interno a uno studio, deve rendere disponibili le modifiche con la stessa licenza. Inoltre deve impostare `SOURCE_URL` all'indirizzo dove si trova il codice modificato.
- **Nessuna parte chiusa.** Non si può distribuire il progetto, né una sua parte, con una licenza che neghi questi diritti.
- **I dati non sono coperti.** La licenza riguarda il codice, non i dati dei partecipanti, che restano soggetti alle regole dello studio e alla normativa sulla privacy.

Questa sezione è un riassunto. Il testo che vale è quello della licenza; per dubbi chiedi all'ufficio legale dell'università.
