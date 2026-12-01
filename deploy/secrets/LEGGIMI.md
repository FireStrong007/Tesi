# Password per Docker (fuori da git)

`compose.yaml` legge da questa cartella le password del backup dei due server dei dati, come Docker secrets:

- `vitabridge-backup-password.txt`
- `heartbridge-backup-password.txt`

Ogni file contiene solo la password; l'a capo finale viene ignorato. Il container la legge da `/run/secrets/…` tramite `BACKUP_PASSWORD_FILE`, quindi la password non compare tra le variabili d'ambiente del container (`docker inspect`).

Sul server rendi i file leggibili solo a chi gestisce Docker, per esempio con `chmod 600`. Tutti i file di questa cartella, tranne questo, sono esclusi da git (`.gitignore`).
