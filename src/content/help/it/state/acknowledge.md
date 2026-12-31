---
title: Confermare i comandi
summary: Comunica ad Alexa e Google se un comando ha funzionato, invece di darlo per scontato.
order: 2
source: 2
related: state/report-state, reference/node-settings
---

Ogni nodo **alexa-smart-home-v3** ha **Auto Acknowledge** attivato quando lo aggiungi. Il nodo comunica quindi subito ad Alexa o Google che il comando ha funzionato. È la scelta giusta per quasi tutti i flow.

## Prima controlla {#manual}

Se vuoi controllare che il dispositivo abbia davvero fatto quello che gli è stato chiesto (ad esempio una porta del garage), disattiva **Auto Acknowledge** e rispondi tu:

1. Fai passare il messaggio del nodo **alexa-smart-home-v3** attraverso i tuoi nodi. Conserva il messaggio originale: i suoi campi nascosti (`msg._messageId`, `msg._endpointId`, `msg._confId`) identificano il comando.
2. Imposta `msg.acknowledge` su `true` se ha funzionato, su `false` se no.
3. Invialo a un nodo **alexa-smart-home-v3-resp**.

```warning
Rispondi entro 1 secondo dal comando. Alexa smette di aspettare dopo circa 1,5 secondi e Google dopo 2 secondi, e poi dicono che il dispositivo non risponde. Un nodo di risposta che riceve una risposta in ritardo mostra un avviso in Node-RED.
```

Con Auto Acknowledge disattivato, i messaggi arrivano con `msg.acknowledge` impostato su `false`. Impostalo su `true` prima che raggiungano anche un nodo di stato, altrimenti il loro stato non viene segnalato.
