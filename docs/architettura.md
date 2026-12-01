# Architettura

Come sono fatte VitaBridge e HeartBridge, chi fa cosa e dove mettere le mani per i cambiamenti più probabili. Per installare e configurare: il [README](../README.md). Per il perché delle scelte: [decisioni.md](decisioni.md).

## Il flusso dei dati

```mermaid
flowchart LR
  T[Telefoni dei partecipanti<br/>app di terzi] -->|caricano| S[(Server dello studio<br/>SQLite, non si tocca)]
  S -->|GET /admin/backup<br/>ogni ora, HTTP Basic| C[(Copia verificata<br/>sola lettura)]
  C --> N[Server Node<br/>account, isolamento,<br/>confronto, monitoraggio]
  A[(Database degli account<br/>scritto solo da noi)] <--> N
  N -->|/api: solo le righe<br/>della persona collegata| B[(Copia nel browser<br/>SQLite su OPFS)]
  B -->|adattatore| V[Tabelle dell'app] --> G[Home e grafici]
  N -->|/api/compare: solo<br/>mediane, percentili, medie| G
```

Lo stesso flusso in testo:

```
server dello studio → copia in sola lettura → server Node → /api → copia nel browser → adattatore → grafici
   (non si tocca)      (backup, verificata)   (account,            (solo i propri     (tabelle    (Home,
                                               isolamento)          dati)              dell'app)   Grafici)
```

1. **Server dello studio.** I telefoni caricano lì i dati dei dispositivi, con app di terzi. Lo schema è definitivo (`user_version = 1`) e non lo modifichiamo mai, né lui né i suoi dati.
2. **Copia in sola lettura.** In produzione il nostro server la scarica con `GET /admin/backup`, la controlla (`quick_check`, versione, tabelle e colonne) e la mette in uso con un rename atomico (`packages/server/src/data-source.ts`). In sviluppo legge un file locale. La copia si apre sempre con `mode=ro&immutable=1` (`src/sqlite.ts`).
3. **Server Node** (`packages/server`):
   - gestisce login, sessioni e permessi in un database suo (`AUTH_DB`);
   - per ogni partecipante legge solo le sue righe (`src/participant-data.ts`, l'unico modulo che tocca le tabelle sanitarie);
   - calcola in un worker la cache del confronto con gli altri (`src/comparison/`);
   - in HeartBridge calcola i riassunti del monitoraggio (`src/monitor.ts`).
4. **Copia nel browser** (`packages/core/src/sync/`): il browser scarica le tabelle del server della persona collegata in SQLite (WebAssembly, su OPFS), le prime volte per intero e poi solo gli ultimi giorni. Confronta i conteggi con il server e cancella la copia all'uscita o quando cambia persona o sorgente.
5. **Adattatore** (`packages/core/src/adapters.ts`): trasforma le tabelle del server, Garmin in formato Gadgetbridge o Gima, nelle **tabelle dell'app**, uguali per i due dispositivi (`activity_sample`, `sleep_stage_sample`, `spo2_sample`, …). È SQL: viste o tabelle ricostruite solo dal giorno cambiato in poi.
6. **Calcoli e grafici:**
   - `db/queries.ts`, `day-data.ts` e `range-data.ts` calcolano giorno, settimana e mese dalle tabelle dell'app;
   - le pagine React disegnano i grafici SVG fatti a mano (`apps/web/src/components/charts/`).

Il server usa **le stesse funzioni di core** del browser (adattatore, query, confronto). Per questo i numeri del partecipante, quelli del confronto e quelli dei test coincidono.

## I pacchetti

Workspace npm, un solo `node_modules`:

| Pacchetto | Cosa contiene | Può usare |
|---|---|---|
| `packages/core` (`@bridge/core`) | calendario del fuso dello studio (`time-zone.ts`), calcoli (`metrics.ts`), formati, schemi dei server (`server/schema.ts` Garmin, `gima/schema.ts` Gima), adattatori (`server/views.ts`, `gima/views.ts`), query, confronto (`comparison/`), monitoraggio (`monitor.ts`), copia del browser e sincronizzazione (`sync/`), catalogo delle app (`datasets.ts`) | solo TypeScript puro: il compilatore rifiuta le API del browser e di Node |
| `packages/server` (`@bridge/server`) | server Hono: configurazione (`config.ts`), sorgente dei dati, account e sessioni (`auth/`), API (`app.ts`), web app compilata (`web.ts`), comandi per gli amministratori (`admin-cli.ts`) | core, Node ≥ 24 (`node:sqlite`) |
| `apps/web` (`@bridge/web`) | l'app React: accesso, area del partecipante, area amministratore, grafici, il worker SQLite | core, API del browser |
| `packages/synth` (`@bridge/synth`) | solo sviluppo e test: lettore e scrittore FIT, generatore demo, conversione FIT → righe Gadgetbridge, database sintetici con gli schemi reali | core |

Core non importa mai da `apps/*` né da `packages/server`. Il server non importa da `apps/web`.

## Due app, un solo codice

L'app si sceglie in due punti, che devono coincidere: la web app controlla `/api/auth/me` e rifiuta un server dell'altra app.

- **Server:** la variabile `APP` sceglie in `packages/core/src/datasets.ts`:
  - lo schema del database dello studio;
  - le tabelle obbligatorie;
  - le tabelle sanitarie che un partecipante scarica;
  - le colonne dei dispositivi mostrabili (mai `identifier` né `hardware_id`);
  - le metriche del confronto.
- **Web app:** si sceglie alla build (`vite build --mode heartbridge` → `VITE_APP`). `apps/web/src/brand.ts` (`BRANDS`) contiene:
  - nome e frase sotto il nome;
  - il nome del dispositivo nelle frasi («il tuo bracciale» / «il tuo orologio»);
  - `missing`: le sezioni che il dispositivo non misura, nascoste (`"hidden"`) o mostrate con «Non disponibile con questo dispositivo» (`"unavailable"`);
  - le sezioni proprie di HeartBridge (ECG, pressione, temperatura), la batteria e i minuti attivi.
- **Aspetto:** icona e manifest in `apps/web/brands/<app>/`, serviti dal plugin `bridge-brand` di `vite.config.ts`, che mette anche `data-brand` su `<html>`. La palette sta in `index.css` (`:root[data-brand=…]`).
- **Adattatore:** `adapters.ts VIEWS_OF` sceglie le viste Garmin (`server/views.ts LOCAL_VIEWS`) o Gima (`gima/views.ts GIMA_VIEWS`). Producono le stesse tabelle dell'app; quello che un dispositivo non misura è una vista vuota (`emptyView`, colonne in `server/views.ts APP_COLUMNS`).

## Regole che attraversano tutto

- **Fuso dello studio.** Giorni e ore sono sempre quelli di Europe/Rome (`core/time-zone.ts`), mai quelli del computer; i database sono in UTC. I test del calendario girano anche con il fuso di New York.
- **Valori non validi.** Si filtrano in un solo punto per dispositivo:
  - Gima: `GIMA_VALID` in `gima/views.ts`;
  - Garmin: −1 → NULL nelle viste di `server/views.ts`.
- **Giorno valido.** Un giorno è valido con almeno `VALID_DAY_MIN_HOURS` ore distinte con battito, ed è la stessa definizione per il partecipante, il confronto e i test.
- **Isolamento.**
  - Il partecipante è sempre quello della sessione: nessuna richiesta accetta un suo numero dal browser.
  - Un account vale solo se numero e codice del partecipante corrispondono ancora nei dati (`auth/link.ts`).
  - Gli amministratori non ricevono righe sanitarie; in HeartBridge il permesso «monitoraggio» dà solo riassunti giornalieri.
  - `tests/isolation.test.ts` lo verifica su entrambe le app.
- **Lingua.** Testi dell'interfaccia e messaggi per le persone in italiano; commenti e nomi nel codice in inglese.

## Come fare…

Ogni ricetta indica i file in ordine e i test da aggiungere. Dopo ogni modifica: `npm run typecheck`, `npm test` e `npm run build`, poi una prova nel browser a 390 px e su computer.

### …aggiungere una metrica

Esempio: un valore che il dispositivo già invia e che l'app non mostra ancora.

1. **Dato nel database dello studio.** Controlla in quale tabella sta (`core/src/server/schema.ts` o `gima/schema.ts`). Se la tabella non è ancora tra quelle che un partecipante scarica, aggiungila a `dataTables` in `datasets.ts`, con colonna e unità del tempo.
2. **Tabella dell'app.**
   - Aggiungi una vista all'adattatore di ciascun dispositivo: `server/views.ts` per Garmin, `gima/views.ts` per Gima (ms → s, filtro dei valori non validi).
   - Se un dispositivo non la misura, usa una vista vuota con le colonne in `APP_COLUMNS`.
3. **Calcolo.** Leggila in `db/queries.ts` e portala in `day-data.ts` (giorno) e `range-data.ts` (settimana e mese).
4. **Interfaccia.**
   - Una voce in `ALL_METRICS` di `apps/web/src/pages/charts.tsx`, con i suoi periodi e il grafico.
   - Se serve, una tessera nella Home (`pages/dashboard.tsx`).
   - Un colore in `index.css`, in chiaro e in scuro.
   - Se un'app non deve mostrarla, aggiungila a `OptionalSection` e a `missing` in `brand.ts`.
5. **Stato vuoto.** Se il dispositivo non ha mai registrato il dato, la sezione dice perché (`apps/web/src/lib/empty-states.ts`).
6. **Confronto** (facoltativo):
   - il nome in `COMPARE_METRICS` (`comparison/types.ts`);
   - il valore giornaliero in `comparison/daily-values.ts`;
   - le parole della frase in `METRIC_WORDS` (`comparison/aggregate.ts`);
   - la metrica in `compareMetrics` di `datasets.ts` per le app che la confrontano.
7. **Test:**
   - l'adattatore su righe scritte a mano (`core/tests/views.test.ts`, `gima.test.ts`);
   - il calcolo del giorno e del periodo;
   - se è nel confronto, `server/tests/compare.test.ts`;
   - i database sintetici (`packages/synth/src/garmin-db.ts`, `gima-db.ts`) devono contenere il dato, con almeno un partecipante che non ce l'ha.

### …aggiungere un bracciale o una terza app

Un dispositivo nuovo con un server dei dati suo ha uno schema diverso, quindi diventa una terza app.

1. **Schema:** `core/src/<dispositivo>/schema.ts`, copiato dalle tabelle del database reale (`sqlite_master`), con il suo `user_version`.
2. **Adattatore:** `core/src/<dispositivo>/views.ts`, che produce **tutte** le tabelle dell'app, vuote dove il dispositivo non misura. Prendi `gima/views.ts` come modello: blocchi di tempo, valori non validi, sonno. Poi aggiungi l'app a `VIEWS_OF` in `adapters.ts`.
3. **Catalogo:** l'app in `APPS` e `DATASETS` (`datasets.ts`): schema, tabelle obbligatorie, tabelle sanitarie con il tempo, colonne dei dispositivi mostrabili, metriche del confronto.
4. **Web app:**
   - una voce in `BRANDS` (`brand.ts`);
   - icona e manifest in `apps/web/brands/<app>/`;
   - nome e colore del tema in `vite.config.ts` (`TITLE`);
   - la palette `:root[data-brand="<app>"]` in `index.css`, chiara e scura;
   - uno script `build:<app>` in `apps/web/package.json`, aggiunto a `build` nel `package.json` principale;
   - la cartella predefinita della build in `config.ts` (`webDir`).
5. **Sviluppo e test:**
   - un generatore sintetico in `packages/synth`;
   - un caso in `scripts/dev.mjs`;
   - i test dell'adattatore su righe scritte a mano;
   - l'app nei test del server che girano «su entrambe le app» (`isolation`, `sync`, `compare`).
6. **Docker:** un servizio in `compose.yaml` (porta, volumi, segreto) e in `compose.file.yaml`, e la build in più nel `Dockerfile`.

Cerca nel codice `heartbridge` per trovare i punti che distinguono le app: sono pochi e tutti voluti.

Un **altro modello Garmin** con lo stesso formato Gadgetbridge non richiede una nuova app. Basta verificare che i suoi dati passino dall'adattatore Garmin (`server/views.ts`), e aggiungere eventualmente le sezioni mancanti a `missing`.

### …aggiungere un permesso da amministratore

Esempio: un permesso «esportazione».

1. **Database degli account:** una migrazione nuova **in fondo** a `MIGRATIONS` in `packages/server/src/auth/store.ts`, che aggiunge la colonna `perm_<nome>`. Le migrazioni non si modificano mai: si aggiungono soltanto.
2. **Tipi e regole:** il nome in `Permission` e in `Permissions`, poi `permissionsIn` (in quali app vale), `defaultPermissions` (chi lo riceve per impostazione predefinita) e `create`.
3. **Comandi:** il nome italiano in `--permessi` di `admin-cli.ts` e in `describePermissions`.
4. **API:** le route nuove con `requirePermission("<nome>")` in `app.ts`. Ogni accesso a dati sanitari scrive nel registro (`AUDIT_ACTIONS`).
5. **Web app:** `permissions` in `auth.tsx`, la sezione in `pages/admin.tsx` (menu e barra del telefono) mostrata solo a chi ha il permesso, e la sua etichetta nel Registro.
6. **Test:** come `server/tests/monitor.test.ts`:
   - 401 senza accesso, 403 senza permesso e per i partecipanti, 404 nell'app che non lo prevede;
   - la migrazione degli amministratori esistenti;
   - `admin:create --permessi`.

### …cambiare una soglia

| Soglia | Dove | Come |
|---|---|---|
| ore con battito per un giorno valido (12) | `VALID_DAY_MIN_HOURS`; predefinito `DEFAULT_VALID_DAY_HOURS` in `core/metrics.ts` | variabile d'ambiente, senza toccare il codice |
| altri partecipanti minimi per il confronto (5) | `COMPARE_MIN_PARTICIPANTS`; minimo assoluto `MIN_USERS` in `core/comparison/aggregate.ts` | variabile d'ambiente (non sotto 5) |
| giorni confrontabili per la frase di riepilogo (7) | `MIN_VALID_DAYS` in `core/metrics.ts` | codice |
| durata delle sessioni, tentativi di accesso | `SESSION_IDLE_*`, `LOGIN_MAX_FAILURES`, `LOGIN_WINDOW_MIN` | variabili d'ambiente |
| frequenza dei download e di «Sincronizza» | `BACKUP_INTERVAL_MIN`, `SYNC_REFRESH_MIN_AGE_MIN` | variabili d'ambiente |
| valori validi di Gima (temperatura 30–43 °C, 0 = non misurato) | `GIMA_VALID` in `core/gima/views.ts` | codice |
| frequenza e unità dell'ECG | `core/gima/ecg.ts` | codice (da confermare con il gestore del server) |
| fasce dello stress Garmin, passo medio predefinito (75 cm) | `core/metrics.ts` | codice |
| interruzione delle linee nei grafici (2,5 × l'intervallo tipico) | `GAP_FACTOR` in `core/line-gaps.ts` | codice |
| scale del grafico del sonno (battito, SpO2, respirazione) | `overlayScale` in `apps/web/src/lib/sleep-overlay.ts` | codice |
| giorni della media del monitoraggio (7) | `MONITOR_DAYS` in `core/monitor.ts` | codice |
| finestra della sincronizzazione nel browser (3 giorni) | `WINDOW_DAYS` in `core/sync/sync.ts` | codice |

Una soglia nel codice di core vale insieme per il browser, il server e i test, perché tutti usano le stesse funzioni. Cambiala lì e aggiorna i test che la fissano.

## Test

- `packages/core/tests`: calcoli, calendario (con due fusi), adattatori su righe scritte a mano, confronto, monitoraggio.
- `packages/server/tests`:
  - isolamento tra partecipanti, account e permessi, configurazione, segreti mai nei log;
  - sincronizzazione contro il server vero in memoria, confronto, monitoraggio, web app servita, documentazione delle variabili.
- `packages/synth/tests`: i database sintetici e il controllo di `data/`.
- `apps/web/tests`: i moduli puri della web app (fasi del sonno, scale, monitoraggio).

I test che usano dati reali (`data/GimaDB.db`, un export di Gadgetbridge) si saltano da soli se i file mancano. Quei file non vanno mai in git.
