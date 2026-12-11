# Decisioni

Le scelte fatte durante il lavoro, con il loro motivo, per chi non l'ha seguito. Ogni voce dice cosa si è deciso, perché, e dove sta nel codice. Prima di cambiare una di queste scelte conviene capire il motivo: molte nascono da un problema trovato sui dati veri.

## Nome

**VitaBridge si chiama LifeBridge (dicembre 2026).**
Il nome è cambiato prima della pubblicazione, quando non c'erano ancora account né copie da migrare. È cambiato ovunque, compreso l'identificativo tecnico (`APP=lifebridge`, `apps/web/brands/lifebridge`, il servizio e i volumi Docker `lifebridge`, `deploy/lifebridge.env`), così chi continua il progetto trova un nome solo. Il vecchio nome resta nella cronologia, nel piano originale e nel ramo `legacy-bluetooth`. Un server avviato con il vecchio `APP=vitabridge` si ferma e dice di usare `APP=lifebridge`.

## Dati e server

**Le app leggono soltanto: il server dello studio non si tocca.**
I dati arrivano sui server dello studio dai telefoni, con app di terzi; lo schema è definitivo (`user_version = 1`) e il server è gestito da altri. Il nostro server legge una copia, non modifica né il codice, né lo schema, né i dati dell'altro, e non ha bisogno di nessuna sua modifica.
→ `packages/server/src/data-source.ts`, `src/sqlite.ts`.

**In produzione si scarica una copia (`GET /admin/backup`), non si legge il file dello studio.**
Il database dello studio è SQLite in modalità WAL, scritto da un altro processo. Aperto da una cartella condivisa o montata in sola lettura dà letture incoerenti, oppure crea file `-wal` e `-shm` accanto a quelli dello studio. Una copia scaricata e verificata è invece un file fermo:
- si controlla con `quick_check`, la versione e le tabelle;
- si mette in uso con un rename atomico;
- se il download fallisce resta l'ultima valida.

La modalità `file` resta per lo sviluppo.
→ `data-source.ts`; spiegazione per chi installa nel README.

**Le copie si aprono con `mode=ro&immutable=1`, `readOnly` e `PRAGMA query_only`.**
Così SQLite non crea nessun file accanto alla copia e nessuna istruzione può scriverci. Un controllo nei test fa fallire tutto se un file di `data/` cambia.
→ `src/sqlite.ts`, `vitest.global-setup.ts`.

**Il database degli account è separato da quello dei dati, e legato alla sorgente dei dati.**
Il database dei dati non si scrive mai, quindi tutto ciò che è nostro (account, sessioni, registro, obiettivi) sta in un file a parte. È legato all'impronta della sorgente (app, modalità, percorso o indirizzo): su un'altra sorgente il server non parte. Il motivo è un difetto trovato provando i dati reali: un account creato sui dati sintetici, usato sui dati reali, mostrava i dati di un'altra persona con lo stesso numero.
→ `src/auth/store.ts` (`bindSource`), `npm run admin:accept-source`.

**Un account vale solo se numero e codice del partecipante vanno ancora insieme.**
Un database dello studio ricreato può assegnare gli stessi numeri a persone diverse. Il server controlla numero e codice all'accesso e a ogni richiesta di dati. Se non corrispondono, l'account resta «da verificare» e non riceve dati; solo un amministratore lo ricollega, con un clic, e l'azione resta nel registro. Gli account senza codice, più vecchi, sono «da ricreare». Il confronto cerca chi chiede per codice, mai per numero.
→ `src/auth/link.ts`.

**`node:sqlite` invece di `better-sqlite3`.**
npm 12 blocca gli script di installazione che servirebbero a `better-sqlite3`, mentre `node:sqlite` è incluso in Node 24 e non va compilato. Per questo serve Node ≥ 24.
→ `packages/server/src/sqlite.ts`.

**Il server serve anche la web app compilata, dallo stesso indirizzo.**
Il cookie di sessione funziona senza CORS e senza configurazioni in più, e GitHub Pages, che non può ospitare un server, non si usa più.
→ `src/web.ts`.

## Account e sicurezza

**Due ruoli: partecipante e amministratore.**
- Il partecipante vede solo i propri dati; il server lo ricava dalla sessione e non accetta mai un numero di partecipante dal browser.
- L'amministratore crea e gestisce gli account, ma non riceve righe sanitarie.

→ `src/app.ts`, `src/participant-data.ts`; test `isolation.test.ts`.

**Gli amministratori si creano e si recuperano solo dalla riga di comando del server.**
Una procedura di recupero dal web sarebbe un punto d'attacco in più. Chi ha accesso al server può già fare tutto, quindi la riga di comando non aggiunge rischi. Il primo amministratore si può creare anche da variabili d'ambiente.
→ `src/admin-cli.ts`.

**Permessi separati per gli amministratori: «gestione account» e «monitoraggio».**
Il monitoraggio mostra dati sanitari, anche se solo come riassunti: deve poterlo avere chi segue i pazienti senza gestire gli account, e viceversa. Per questo è un permesso distinto, e ogni consultazione resta nel registro.
→ `auth/store.ts` (migrazione 4), `app.ts` (`requirePermission`).

**Monitoraggio solo in HeartBridge, solo riassunti, solo dalla tabella della pressione.**
HeartBridge sarà usata da donne in gravidanza e persone con insufficienza cardiaca, per cui pressione e battito vanno seguiti. Il monitoraggio mostra:
- l'ultima misura del giorno;
- le medie del giorno e dei 7 giorni;
- minimo e massimo del battito.

Non mostra righe, soglie né colori d'allarme. La media dei 7 giorni è la media delle medie giornaliere, perché un giorno con molte misure non deve pesare più degli altri. Le pressioni registrate insieme agli ECG non sono incluse, finché non si decide altrimenti. È un cambio di regola rispetto al piano iniziale, che escludeva ogni dato sanitario per gli amministratori: il consenso dei partecipanti è da confermare (vedi [problemi-aperti.md](problemi-aperti.md)).
→ `packages/core/src/monitor.ts`, `packages/server/src/monitor.ts`.

**Sessioni che scadono per inattività: 30 giorni per i partecipanti, 8 ore per gli amministratori.**
Il partecipante usa l'app dal proprio telefono e non deve rientrare ogni volta. L'amministratore vede dati di tutti e spesso da computer condivisi.
→ `SESSION_IDLE_*`.

**Password temporanee mostrate una sola volta, cambio obbligatorio al primo accesso.**
L'amministratore non conosce la password che il partecipante userà.
→ `app.ts`, `admin-cli.ts`.

**Segreti anche da file (`ADMIN_PASSWORD_FILE`, `BACKUP_PASSWORD_FILE`).**
Con i Docker secrets la password non compare tra le variabili d'ambiente del container, che chi può usare Docker legge con `docker inspect`.
→ `src/config.ts`.

## La copia nel browser

**I dati della persona collegata stanno nel browser, in SQLite su OPFS.**
I grafici si aprono subito, anche senza connessione, e il server manda solo le righe nuove. All'uscita, o se cambiano persona o sorgente, la copia si cancella.
→ `packages/core/src/sync/`, `apps/web/src/app-context.tsx`.

**Sincronizzazione: ultimi 3 giorni per tabella e dispositivo, poi confronto dei conteggi.**
I dati sul server possono arrivare in ritardo o essere sostituiti, e non c'è una colonna «modificato il». I conteggi per tabella e dispositivo scoprono quello che la finestra non vede; in quel caso si riscarica tutto il dispositivo per quella tabella.
→ `core/sync/sync.ts`.

**«Sincronizza» scarica una copia nuova dal server dello studio solo se quella in uso ha più di 5 minuti; il download automatico avviene ogni 60.**
Molti partecipanti che premono insieme non devono moltiplicare i download. Entrambi i valori si configurano.
→ `SYNC_REFRESH_MIN_AGE_MIN`, `BACKUP_INTERVAL_MIN`.

**Le tabelle dell'app si ricostruiscono solo dal giorno toccato in poi.**
Ricostruire tutto a ogni apertura costava secondi sul telefono. All'avvio non si ricostruisce niente.
→ `adapters.ts updateAppTables`.

## Calcoli

**Stessi calcoli di Gadgetbridge per i dati Garmin.**
I dati del server Garmin sono nel formato di Gadgetbridge, quindi l'app ne segue le regole:
- contatori giornalieri trasformati in valori al minuto;
- fasi del sonno come limite finale del periodo;
- fasce dello stress Garmin;
- calorie a riposo proporzionate all'ora.

L'adattatore è stato verificato su un export reale: i valori coincidono con quelli che la vecchia app calcolava dai file FIT dello stesso export. I limiti noti del formato restano:
- i totali di mezzanotte possono essere sovrascritti dal file successivo;
- parte della distanza si perde.

→ `core/server/views.ts`, `core/metrics.ts`.

**Distanza: si stima solo dove i passi non hanno nessuna distanza misurata dopo di loro nello stesso giorno.**
La stima è passi × passo medio della persona, calcolato sui suoi minuti con distanza (almeno 60 minuti e 1.000 passi), altrimenti 75 cm. Nell'interfaccia è indicata come «stimata». La distanza persa dentro il contatore non si vede e non si può stimare.
→ `core/db/queries.ts`, `metrics.ts`.

**Giorno valido: almeno 12 ore distinte con battito, una sola definizione per tutti.**
Un giorno in cui il dispositivo è stato indossato poco darebbe medie e confronti fuorvianti. La stessa regola vale per l'app, il confronto e i test, anche per Gima. Si configura con `VALID_DAY_MIN_HOURS`.
→ `core/metrics.ts`.

**Giorni e ore sempre nel fuso dello studio (Europe/Rome).**
I partecipanti sono in Italia, ma un telefono o un computer possono avere un altro fuso. I database sono in UTC.
→ `core/time-zone.ts`; i test girano anche con il fuso di New York.

**Valori non validi filtrati in un solo punto per dispositivo.**
Nei dati veri ci sono valori impossibili, come 0 per «non misurato» o temperature fuori scala. Filtrarli nei grafici li farebbe sfuggire da qualche parte.
→ `GIMA_VALID` in `core/gima/views.ts`; −1 → NULL in `server/views.ts`.

**Linee dei grafici spezzate dopo 2,5 volte l'intervallo tipico della serie.**
Gli orologi Gima misurano a distanza di diversi minuti, i Garmin al minuto. Una soglia fissa nascondeva quasi tutte le misure Gima. Il vecchio valore fisso resta come minimo, quindi i grafici Garmin non cambiano; le misure isolate si disegnano come punti.
→ `core/line-gaps.ts`.

**Grafici del giorno sempre su 00:00–24:00, con la fascia del sonno evidenziata.**
Prima alcuni grafici partivano dalla sera prima, ed era difficile confrontarli. La notte intera si vede nel grafico del sonno. La SpO2 della Home è la media notturna sul sonno reale; senza sonno registrato è la media del giorno, con il nome che lo dice.
→ `apps/web/src/pages/charts.tsx`, `core/day-data.ts`.

## Confronto con gli altri partecipanti

**Calcolato sul server; il browser riceve solo aggregati.**
Il browser non deve mai avere i dati di altri. Il server tiene in memoria i valori giornalieri di ognuno, ricalcolati in un worker quando arriva una copia nuova. Durante il calcolo risponde con la cache precedente.
→ `packages/server/src/comparison/`.

**Mediana e fascia 25°–75° percentile, con la media nel pannello sotto il grafico.**
La mediana non si sposta per un solo partecipante con valori estremi. La media c'è perché è il numero che le persone si aspettano, accompagnata da n. Le parole usate nell'interfaccia sono «partecipante tipico (mediana)», «metà dei partecipanti» e «media (n = …)».
→ `core/comparison/aggregate.ts`.

**Almeno 5 altri partecipanti con dati, altrimenti niente confronto.**
Con meno persone un aggregato rivela quasi il valore di qualcuno. La soglia si può alzare con `COMPARE_MIN_PARTICIPANTS`, non abbassare.
→ `MIN_USERS`.

**Confronto su tutti i partecipanti dello stesso server.**
Nei dati non c'è un campo che dica il gruppo (gravidanza, insufficienza cardiaca), né età o sesso. Vedi le proposte in [problemi-aperti.md](problemi-aperti.md).

**La frase di riepilogo usa solo i giorni confrontabili, e lo dice.**
Un giorno conta se è concluso e se il confronto esiste sia per il partecipante sia per gli altri; il giorno in corso entra solo dopo mezzanotte. Per l'intensità contano le settimane complete. Esempio: «Novembre, su 24 giorni confrontabili: … Fai più passi di circa 40 partecipanti su 100». Il verbo cambia con la metrica.
→ `core/comparison/cohort.ts`, `aggregate.ts`.

**HeartBridge confronta passi, calorie, sonno, SpO2, respirazione e HRV; mai pressione e temperatura.**
Su pressione e temperatura un confronto con gli altri potrebbe sembrare un giudizio clinico, e l'app non ne dà. Il server rifiuta anche le metriche che l'orologio non misura.
→ `compareMetrics` in `datasets.ts`.

## HeartBridge e dati Gima

**Un solo progetto, due configurazioni.**
Le due app differiscono solo per dispositivo e per alcune sezioni: due copie del codice divergerebbero subito. Il server sceglie l'app con `APP`, la web app alla build; l'adattatore porta i dati Gima nelle stesse tabelle dell'app Garmin.
→ `datasets.ts`, `apps/web/src/brand.ts`, `core/gima/views.ts`.

**Le sezioni che l'orologio non misura sono nascoste.**
Si tratta di stress, Body Battery, minuti di intensità, battito a riposo, fase REM e momenti di irrequietezza. Mostrarle vuote confonderebbe, e il battito a riposo non viene stimato. Si possono rendere visibili con «Non disponibile con questo dispositivo», cambiando `missing` in `brand.ts`.

**ECG: frequenza 83,33 Hz (250/3), unità «del dispositivo», da confermare.**
Il codice dell'app Android Gima fa la media di 3 campioni a 250 Hz. Il battito ricavato dai picchi del tracciato coincide meglio con quello registrato a 83,33 Hz che alle altre frequenze candidate. L'unità non è documentata. Il visualizzatore mostra l'avviso finché il gestore del server non conferma.
→ `core/gima/ecg.ts`.

**Le valutazioni dell'ECG sono quelle dell'orologio, con parole prudenti.**
L'app non calcola diagnosi. Mostra la valutazione del dispositivo («Ritmo normale», «Possibili battiti prematuri atriali»…) con la nota «Valutazioni automatiche del dispositivo, non sono diagnosi mediche».
→ `core/gima/ecg.ts`, `apps/web/src/components/ecg-parts.tsx`.

**`DISTANCE_CM` di Gima contiene metri.**
L'app Android salva la distanza dell'orologio così com'è, e i dati veri danno un valore per passo plausibile solo se letto in metri. L'adattatore converte; è da confermare.
→ `core/gima/views.ts`.

**ECG come metrica di Grafici, con zoom come velocità della carta.**
Giorno, Settimana e Mese funzionano come per le altre metriche. La velocità va per passi standard (12,5 · 25 · 50 · 100 mm/s) e il quadretto resta della stessa grandezza: chi legge ECG ragiona in mm/s.
→ `apps/web/src/components/charts/ecg.tsx`.

## Interfaccia

- **Tutto in italiano.** Le date sono frasi con la sola prima lettera maiuscola («Giovedì 26 novembre 2026»). I commenti e i nomi nel codice sono in inglese.
- **Grafici SVG fatti a mano** invece di una libreria. Danno il controllo di gesti, fasce, linee spezzate e accessibilità, con un comportamento uguale in tutti i grafici.
- **Stati vuoti espliciti per sezione** («Il tuo bracciale non ha ancora registrato dati sul sonno»), perché i dati sono disomogenei tra i partecipanti.
- **Monitoraggio senza soglie né colori d'allarme.** L'app non fa valutazioni cliniche. Le righe non sono cliccabili: una pagina di dettaglio è una proposta aperta.
- **Niente pagina Allenamenti, niente Bluetooth.** I dati arrivano solo dal server dello studio. La vecchia app resta nel ramo `legacy-bluetooth`.
- **Link «Codice sorgente»** nella pagina di accesso, in Impostazioni e nell'area amministratore, per la licenza AGPL-3.0 (vedi il README).

## Sviluppo e pubblicazione

**Database sintetici con gli schemi reali per sviluppo, test e CI.**
I dati reali non possono entrare in git né in CI. Il generatore Garmin riusa la conversione FIT → Gadgetbridge, così i dati finti hanno le stesse particolarità di quelli veri. Alcune sezioni sono volutamente vuote, e `--cohort` aggiunge molti partecipanti per provare il confronto.
→ `packages/synth`.

**Nessun dato reale in git, nemmeno nei test.**
Il repository è pubblico. I test che usano dati reali li leggono da file locali fuori da git e si saltano senza. Il 1° dicembre 2026 i dati personali che erano finiti nei test sono stati sostituiti con valori sintetici e tolti da tutta la cronologia.

**Docker: un'immagine per le due app, file system in sola lettura, volumi per account e copie.**
- Una sola build serve tutte e due le app.
- Il container può scrivere solo dove serve.
- Gli account, che sono l'unica cosa da salvare, stanno in un volume a parte.

Le porte sono aperte solo su `127.0.0.1`, perché l'HTTPS lo fa il proxy del server.
→ `Dockerfile`, `compose.yaml`.

**GitHub Actions solo per i controlli, nessuna pubblicazione su GitHub Pages.**
L'app ha bisogno del suo server, e una pagina statica non può funzionare.
→ `.github/workflows/ci.yml`.
