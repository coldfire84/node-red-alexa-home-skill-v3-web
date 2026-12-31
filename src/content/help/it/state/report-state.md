---
title: Mostrare lo stato nelle app Alexa e Google
summary: Fai mostrare alle app se una luce è accesa, e fai avviare routine di Alexa dai sensori.
order: 1
source: 2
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
2. **Quando il dispositivo cambia da solo** (il suo pulsante, un timer, un'altra app): invia il nuovo stato da un tuo nodo function. Questo è un aggiornamento fuori banda. Non ha `msg.command`, quindi non ha bisogno di `msg.acknowledge`:

```js
return { payload: { state: { power: msg.payload } } };
```

La [ricetta per le prese](/help/recipes/plugs) mostra entrambi. Usa un nodo di stato per ogni dispositivo, per lo stesso dispositivo del suo nodo di comando.

## Cosa fa il nodo di stato con i comandi {#limits}

- Le variazioni relative ("più luminosa", "più calda", "alza la temperatura") vengono aggiunte all'ultimo stato segnalato dal nodo, restando nell'intervallo valido. Per "più calda" e "più fredda" il nodo presume una variazione di 500 kelvin: se il tuo flow cambia la luce di un'altra quantità, segnala il valore reale.
- Dopo l'avvio di Node-RED, o quando un deploy riavvia i nodi, il nodo non conosce ancora il valore attuale. Fino ad allora non segnala nulla per luminosità e temperatura colore, e invia la variazione per percentuale, intervallo, volume e temperatura desiderata. Invia una volta lo stato del dispositivo per impostarlo.
- Google invia le velocità dei ventilatori da `"S1"` a `"S10"`. Il nodo di stato le segnala come `rangeValue` da 1 a 10. Nello stato che costruisce il tuo flow, usa il numero.
- Scene, cambi di canale e riproduzione non hanno uno stato. Il nodo di stato li ignora.
- La modalità `ON` del termostato di Google non è uno stato che il nodo accetta: consulta [termostati](/help/recipes/thermostats#on).
- Non copiare `msg.command` nei tuoi messaggi di stato.

## Quando si aggiornano le app {#when}

Luci, prese, serrature, termostati, ventilatori, tende e (solo con Alexa) sensori di contatto e di movimento vengono aggiornati subito in Alexa e Google. Gli altri tipi di dispositivo mostrano lo stato memorizzato quando l'app lo chiede, ad esempio quando apri il dispositivo.

Il primo aggiornamento di un dispositivo viene inviato subito. Gli aggiornamenti nel mezzo secondo successivo vengono uniti e inviati insieme: un valore più recente sostituisce uno precedente, e le variazioni (i nomi che finiscono con Delta) vengono sommate. Una ripetizione dell'ultimo stato inviato dal tuo flow viene scartata, tranne per le variazioni. Anche il servizio scarta un aggiornamento uguale allo stato che ha già.

Non tutte le interfacce hanno uno stato: consulta i [messaggi di stato](/help/reference/state-messages).
