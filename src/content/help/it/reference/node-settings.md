---
title: Impostazioni dei nodi
summary: Le impostazioni dei nodi di account, comando, stato e risposta.
order: 3
source: 1
related: start/install-nodes, state/acknowledge
---

Il pacchetto `node-red-contrib-alexa-smart-home` aggiunge quattro nodi. Questa pagina descrive la versione 0.4.68.

| Nodo | Cosa fa | Impostazioni |
|---|---|---|
| Account (configurazione) | Accede al servizio | Username, Password, MQTT Hostname e Web API Hostname (lasciali come sono), Context Store (uno store in memoria) |
| alexa-smart-home-v3 | Invia al tuo flow ogni comando per un dispositivo | Account, Device, Auto Acknowledge |
| alexa-smart-home-v3-state | Segnala lo stato di un dispositivo | Account, Device |
| alexa-smart-home-v3-resp | Risponde a un comando quando Auto Acknowledge è disattivato | nessuna |

- Aggiungi il tuo account una sola volta e usalo in ogni flow.
- Usa un nodo di comando e un nodo di stato per ogni dispositivo.
- Dopo aver aggiunto un dispositivo su questo sito, usa il pulsante di aggiornamento accanto all'elenco **Device** per vederlo.
- Sotto ogni nodo compare **connected** o **disconnected**.
