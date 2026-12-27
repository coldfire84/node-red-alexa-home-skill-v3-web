---
title: Mostrare lo stato nelle app Alexa e Google
summary: Fai mostrare alle app se una luce è accesa, e fai avviare routine di Alexa dai sensori.
order: 1
source: 1
contexts: report-state
related: state/acknowledge, reference/state-messages, troubleshoot/wrong-state
---

La segnalazione dello stato permette alle app Alexa e Google Home di mostrare lo stato dei tuoi dispositivi, ad esempio se una luce è accesa o quanto è calda la stanza, e permette ai sensori di avviare routine di Alexa. È facoltativa: i comandi vocali funzionano anche senza.

## Attiva Segnala stato {#turn-on}

1. In **I miei dispositivi** scegli **Modifica** per il dispositivo.
2. In **Segnalazione dello stato** attiva **Segnala stato** e scegli **Salva**.

```warning
Disattiva Segnala stato per ogni dispositivo di cui non invii lo stato. Altrimenti Alexa chiede uno stato che non cambia mai e potrebbe mostrare il dispositivo come non raggiungibile.
```

## Invia lo stato dal tuo flow {#send}

Aggiungi un nodo **alexa-smart-home-v3-state** per il dispositivo e inviagli dei messaggi. Ci sono due modi, e la maggior parte dei flow li usa entrambi:

1. **Dopo un comando:** collega il nodo **alexa-smart-home-v3** direttamente al nodo di stato. Il nodo di stato trasforma per te il comando in stato, ad esempio `TurnOn` in `power: "ON"`.
2. **Quando il dispositivo cambia da solo** (il suo pulsante, un timer, un'altra app): invia il nuovo stato da un tuo nodo function. Questo è un aggiornamento fuori banda:

```js
return { payload: { state: { power: msg.payload } }, acknowledge: true };
```

La [ricetta per le prese](/help/recipes/plugs) mostra entrambi. Usa un nodo di stato per ogni dispositivo, per lo stesso dispositivo del suo nodo di comando.

## Cosa il nodo di stato non sa convertire {#limits}

- Le variazioni relative ("più luminosa", "più calda", "alza la temperatura") non vengono trasformate in stato: calcola il nuovo valore nel tuo flow e invialo.
- Scene, cambi di canale e riproduzione non hanno uno stato: non collegarli al nodo di stato.
- Google invia le velocità dei ventilatori da `"S1"` a `"S10"`: prima convertile in numeri.
- Non copiare `msg.command` nei tuoi messaggi di stato.

## Quando si aggiornano le app {#when}

Luci, prese, serrature, termostati, ventilatori, tende e (solo con Alexa) sensori di contatto e di movimento vengono aggiornati subito in Alexa e Google. Gli altri tipi di dispositivo mostrano lo stato memorizzato quando l'app lo chiede, ad esempio quando apri il dispositivo. Un aggiornamento identico al precedente viene scartato, e aggiornamenti inviati a circa un secondo l'uno dall'altro possono essere uniti.

Non tutte le interfacce hanno uno stato: consulta i [messaggi di stato](/help/reference/state-messages).
