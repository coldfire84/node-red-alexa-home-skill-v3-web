---
title: Impostazioni dei nodi
summary: Le impostazioni dei nodi di account, comando, stato e risposta.
order: 3
source: 2
related: start/install-nodes, state/acknowledge
---

Il pacchetto `node-red-contrib-alexa-smart-home` aggiunge quattro nodi. Questa pagina descrive la versione 0.5.0, che richiede Node-RED 4.1 o successivo e Node.js 22.9 o successivo. La finestra di modifica di ogni nodo mostra la versione in basso.

| Nodo | Cosa fa | Impostazioni |
|---|---|---|
| Account (configurazione) | Accede al servizio | Username, Password, MQTT Hostname e Web API Hostname (lasciali come sono) |
| alexa-smart-home-v3 | Invia al tuo flow ogni comando per un dispositivo | Account, Device, Auto Acknowledge, Topic (copiato in `msg.topic`) |
| alexa-smart-home-v3-state | Segnala lo stato di un dispositivo | Account, Device |
| alexa-smart-home-v3-resp | Risponde a un comando quando Auto Acknowledge è disattivato | nessuna |

- Aggiungi il tuo account una sola volta e usalo in ogni flow.
- Nelle impostazioni dell'account, **Check account** verifica nome utente e password prima del deploy. Mostra quanti dispositivi ha l'account, oppure perché l'accesso non è riuscito.
- Usa un nodo di comando e un nodo di stato per ogni dispositivo.
- L'elenco **Device** si carica quando scegli l'account. Dopo aver aggiunto un dispositivo su questo sito, usa il pulsante di aggiornamento accanto all'elenco per vederlo.
- Sotto ogni nodo compare **connected** o **disconnected**.

La versione 0.5.0 non ha l'impostazione Context Store né un'impostazione per inviare lo stato solo dei dispositivi elencati. I nodi tengono in memoria l'ultimo stato di ogni dispositivo e inviano lo stato solo dei dispositivi del tuo account. I flow creati con versioni precedenti continuano a funzionare.
