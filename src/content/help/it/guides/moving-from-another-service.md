---
title: Passare da un altro servizio
summary: Usa questo servizio accanto a un altro, poi sposta i tuoi dispositivi.
order: 4
source: 1
related: start/how-it-works
---

I nodi di questo servizio e quelli di altri servizi simili possono funzionare insieme, così puoi fare delle prove prima di passare.

1. Crea un account qui e segui [Per iniziare](/help/start).
2. Aggiungi qui i tuoi dispositivi. Finché funzionano entrambi i servizi, dai loro nomi diversi, così Alexa sa quale intendi.
3. Controlla i tuoi flow: questo servizio invia `msg.command` e `msg.payload` (consulta i [messaggi](/help/reference/messages)), i nodi di risposta usano `msg.acknowledge` e i nodi di stato si aspettano `msg.payload.state`.
4. Sostituisci i nodi dell'altro servizio con questi, poi rimuovi i dispositivi dall'altro servizio e dall'app Alexa.

I servizi non condividono dati: ti serve un nuovo account qui e devi definire di nuovo i tuoi dispositivi.
