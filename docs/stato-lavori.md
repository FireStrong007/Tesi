# Stato dei lavori

Stato alla consegna (versione `v1.0-tesi`, 1° dicembre 2026).

Il diario dettagliato del lavoro è nella cronologia di git, in questo file com'era nei commit precedenti. Il contenuto utile è passato in tre documenti:
- [architettura.md](architettura.md): com'è fatto il progetto;
- [decisioni.md](decisioni.md): perché è fatto così;
- [problemi-aperti.md](problemi-aperti.md): cosa manca.

## Fasi del piano

Il piano è [piano-multiutente.md](piano-multiutente.md).

| Fase | Stato |
|---|---|
| 0. Preparazione (rami, `.gitignore`, piano) | fatta |
| 1. Workspace (`packages/core`, `apps/web`) | fatta |
| 2. Server di lettura, login, amministrazione | fatta, con i comandi per gli amministratori |
| 3. LifeBridge sui dati del server, verifica dei calcoli con un export | fatta |
| 4. Confronto con gli altri partecipanti | fatta |
| 5. HeartBridge (adattatore Gima, ECG, pressione) | fatta, più il monitoraggio di pressione e battito |
| 6A. Preparazione della pubblicazione e della consegna | fatta |
| 6B. Pubblicazione sul server dello studio | da fare: servono server, indirizzi e credenziali del backup ([problemi-aperti.md](problemi-aperti.md)) |

## Cosa c'è

- **Le due app:** LifeBridge (Garmin) e HeartBridge (Gima). Hanno:
  - accesso con cambio della password al primo ingresso;
  - Home, Grafici (giorno, settimana, mese, «Confronta»), Dispositivi e Impostazioni;
  - in HeartBridge anche ECG, pressione, temperatura e HRV;
  - un'area amministratore con partecipanti e account, registro e, in HeartBridge, monitoraggio.
- **Il server:**
  - legge i dati in sola lettura, in modalità `file` o `backup`;
  - gestisce account, sessioni e permessi;
  - calcola il confronto e il monitoraggio;
  - serve anche le web app compilate, con le intestazioni di sicurezza e `/api/health`.
- **Pubblicazione:**
  - `Dockerfile`, `compose.yaml` (produzione, modalità `backup`, password come Docker secrets) e `compose.file.yaml` (prova in locale sui dati sintetici);
  - GitHub Pages disattivato, con un workflow di soli controlli (`.github/workflows/ci.yml`);
  - licenza AGPL-3.0 con il link «Codice sorgente» nell'app (`SOURCE_URL`).
- **Documentazione:** il README (avvio, comandi, variabili, modalità backup, account, Docker, licenza) e i tre documenti in `docs/`.

## Verifiche della Fase 6A (1° dicembre 2026)

- **Typecheck, test e build** passano. I test che usano dati reali si saltano se i file mancano.
- **Immagine Docker** costruita e provata con `compose.file.yaml` sui database sintetici:
  - i container risultano «healthy», con `/api/health` e le pagine servite dal container;
  - per entrambe le app, a 390 px e su computer: accesso dell'amministratore, account di un partecipante, prima sincronizzazione, Home, Grafici, Dispositivi e Impostazioni;
  - nessuna violazione della Content-Security-Policy, console pulita;
  - gli account restano dopo aver ricreato i container, perché stanno nel volume;
  - i comandi per gli amministratori funzionano dentro il container.
- **Modalità `backup` con `compose.yaml`** contro un finto server dei dati con HTTP Basic:
  - la password arriva come Docker secret e non compare tra le variabili del container;
  - la copia viene scaricata, verificata e messa in uso;
  - nei log non compare nessuna password.

## Nuovo nome (11 dicembre 2026)

VitaBridge è stata rinominata **LifeBridge**, identificativo tecnico compreso (`APP=lifebridge`); il motivo è in [decisioni.md](decisioni.md). In sviluppo: nel proprio `.env` va `APP=lifebridge`, e i database degli account locali col vecchio nome (`auth/vitabridge-…`) non si usano più, quindi gli account di prova vanno ricreati.

## Pulizia della cronologia (1° dicembre 2026)

Alcuni dati personali erano finiti nei test e in due documenti: una notte di sonno con il numero di serie del bracciale, il metabolismo a riposo e i valori giornalieri di un export. Sono stati sostituiti con valori sintetici e **tolti da tutta la cronologia** dei quattro rami (`main`, `legacy-bluetooth`, `formato-server`, `multiutente`), con un push forzato.

I valori attesi della verifica con l'export ora stanno fuori da git (`data/export-expected.json`). Chi aveva clonato il repository prima di quella data deve clonarlo di nuovo.

## Rami

- **`main`:** il progetto (da `multiutente`, a fine Fase 6A).
- **`multiutente`:** il ramo di lavoro delle fasi 0–6A.
- **`legacy-bluetooth`:** la vecchia app con Bluetooth, demo e importazione dei FIT. Non si tocca più.
- **`formato-server`:** lo stato di `main` prima del piano multiutente. Non si tocca più.
