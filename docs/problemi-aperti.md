# Problemi aperti e prossimi passi

Quello che resta da decidere o da verificare, diviso per chi può rispondere, più le proposte e i limiti noti. Le decisioni già prese sono in [decisioni.md](decisioni.md).

## Per il professore

- **Consenso al monitoraggio (HeartBridge).** Il piano iniziale non dava agli amministratori nessun dato sanitario. Ora chi ha il permesso «monitoraggio» vede, per ogni partecipante:
  - pressione: ultima misura, media del giorno e dei 7 giorni;
  - battito: medio, minimo e massimo del giorno, media dei 7 giorni.

  Ogni consultazione resta nel registro. Va confermato che il consenso informato dei partecipanti copra questa consultazione, e da parte di chi (medici, personale dello studio).
- **Chi sono gli amministratori e con quali permessi.** I permessi sono «gestione account» e, solo in HeartBridge, «monitoraggio». Oggi il primo amministratore li ha tutti.
- **Come consegnare le password temporanee ai partecipanti.** L'app la mostra una sola volta all'amministratore, poi va cambiata al primo accesso: di persona, su carta, o in un altro modo.
- **Informativa sulla privacy** per le due app: cosa resta sul telefono (la copia dei propri dati, cancellata all'uscita), cosa resta sul server (account, registro), chi vede cosa.
- **Pressioni registrate con gli ECG nel monitoraggio.** Alcuni ECG hanno una pressione che non compare nella tabella della pressione: sono misure distinte. Oggi il monitoraggio usa solo la tabella. Da decidere se includerle.
- **Soglia del confronto.** Vedi la proposta sotto.

## Per il gestore del server

- **Indirizzi e credenziali di `GET /admin/backup`** per i due server (Garmin e Gima), possibilmente con un account dedicato di sola lettura. Va confermato anche:
  - il formato della risposta: oggi l'app accetta un file SQLite, anche compresso con gzip;
  - le dimensioni attese;
  - quanto spesso si può scaricare (oggi ogni 60 minuti, più «Sincronizza» al massimo ogni 5).
- **ECG Gima:**
  - frequenza di campionamento: l'app usa 83,33 Hz (250/3) e mostra l'avviso «da confermare»;
  - unità dei campioni: forse µV.

  Le costanti stanno in `packages/core/src/gima/ecg.ts`.
- **`DISTANCE_CM` dei dati Gima:** sembra contenere metri, nonostante il nome. L'adattatore converte (`packages/core/src/gima/views.ts`).
- **Temperature Gima fuori scala:** nei dati c'è un valore fisso, molto sotto i 30 °C, che sembra quello dell'orologio quando la misura non c'è. Oggi l'app mostra solo le temperature tra 30 e 43 °C (`GIMA_VALID`).
- **Distanza dei dati Garmin.** Nel formato di Gadgetbridge parte della distanza si perde:
  - ci sono valori −1;
  - la distanza è sommata per tipo di attività dentro ogni file FIT, quindi un tipo che non ricompare nei file successivi perde la sua.

  Servirebbe la distanza di ogni tipo cumulata sulla giornata, o i file FIT originali. Nel frattempo l'app stima solo i passi senza nessuna distanza.
- **Età e sesso dei partecipanti.** Nella tabella `participant` le colonne `birthday` e `gender` esistono; va chiesto se sono compilate e affidabili, per la proposta di confronto per età e sesso.

## Per la pubblicazione

Cosa serve:
- una macchina con Docker e Compose, oppure Node 24;
- due indirizzi con certificato HTTPS, per esempio `vitabridge.<dominio>` e `heartbridge.<dominio>`, con un proxy (Caddy, nginx);
- per ogni server dei dati: URL di `/admin/backup`, utente e password.

Passi, quando ci sarà tutto (dettagli nel README, «Pubblicazione con Docker»):
1. creare `deploy/<app>.env` e i file delle password in `deploy/secrets/`, fuori da git;
2. `docker compose up -d --build`, poi controllare che `docker compose ps` dica «healthy»;
3. configurare il proxy HTTPS, con `TRUST_PROXY=true` e `PUBLIC_ORIGIN` uguale all'indirizzo pubblico;
4. entrare come primo amministratore, cambiare la password e controllare che il primo download dei dati sia riuscito (stato dei dati nel menu);
5. creare un account di prova e aprirlo da un telefono;
6. programmare il backup periodico del volume degli account;
7. togliere `ADMIN_PASSWORD` dalla configurazione dopo il primo avvio.

## Proposte

- **Pagina di dettaglio del partecipante nel monitoraggio.** Oggi le righe del monitoraggio non sono cliccabili. Una pagina per partecipante potrebbe mostrare l'andamento di pressione e battito su settimane e mesi, con gli stessi grafici dell'app. Prima va deciso con il professore cosa può vedere chi ha il permesso. Ogni consultazione andrebbe nel registro come oggi.
- **Confronto per età e sesso.** Oggi il confronto è con tutti i partecipanti dello stesso server, perché nei dati non c'è il gruppo (gravidanza, insufficienza cardiaca). Se `birthday` e `gender` sono compilati, il server potrebbe confrontare ogni partecipante con le persone di fascia d'età e sesso simili. Servono però due accorgimenti:
  - gruppi più piccoli rivelano di più, quindi la soglia minima andrebbe applicata al gruppo e probabilmente alzata;
  - se il gruppo è troppo piccolo, si torna al confronto con tutti, e l'interfaccia lo dice.

  Il calcolo sta in `packages/server/src/comparison/` e `packages/core/src/comparison/`.
- **Soglia del confronto.** Con la soglia minima di 5 altri partecipanti, la mediana coincide spesso con il valore di una sola persona (con 5 valori è il terzo). Quando i partecipanti saranno molti conviene alzarla, per esempio a 10. Si fa con `COMPARE_MIN_PARTICIPANTS`, senza toccare il codice.
- **Cache del confronto aggiornata solo dai giorni nuovi.** Oggi a ogni copia nuova dei dati il server ricalcola tutto. Il tempo cresce con i giorni-persona: con centinaia di partecipanti e mesi di dati diventa lungo, anche se le risposte non si bloccano perché si usa la cache precedente. Il browser aggiorna già le sue tabelle solo dal giorno cambiato: lo stesso si può fare sul server.
- **Etichetta dell'obiettivo nei grafici del giorno**, oggi assente sulla linea a destra.
- **Legenda delle fasce dello stress quando «Confronta» è attivo**, oggi nascosta.

## Limiti noti

- **Totali di mezzanotte (Garmin).** Nel formato di Gadgetbridge un file successivo può sovrascrivere i totali di mezzanotte. È un comportamento di Gadgetbridge, mantenuto di proposito.
- **Avviso in console del worker SQLite** («Ignoring inability to install OPFS sqlite3_vfs»): innocuo, perché l'app usa `opfs-sahpool`.
- **Senza connessione** si vedono i dati già scaricati, ma il confronto richiede la connessione.
- **Browser.** L'app è stata provata con Edge e Chrome. Con altri browser recenti con OPFS (Firefox, Safari) dovrebbe funzionare, ma non è stato verificato.
