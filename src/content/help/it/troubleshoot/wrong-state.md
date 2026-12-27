---
title: L'app mostra lo stato sbagliato
summary: Quando l'app Alexa o Google mostra spenta una luce accesa, o una temperatura vecchia.
order: 3
source: 1
related: state/report-state, reference/state-messages
---

Le app mostrano l'ultimo stato segnalato dal tuo flow. Se è sbagliato, il flow non sta segnalando una modifica.

1. **Segnala stato è attivo** per il dispositivo? Consulta [Segnalare lo stato](/help/state/report-state).
2. **Il nodo di stato riceve la modifica?** Aggiungi un nodo debug prima del nodo di stato. Le modifiche fatte sul dispositivo stesso (il suo pulsante, un timer) richiedono un aggiornamento fuori banda dal tuo flow.
3. **Il messaggio ha il formato giusto?** Deve essere `msg.payload.state` con i nomi e i valori giusti. Consulta i [messaggi di stato](/help/reference/state-messages). Cerca avvisi nella barra laterale di debug di Node-RED.
4. **`msg.acknowledge` è true?** Con Auto Acknowledge disattivato, i comandi arrivano con `false` e il loro stato non viene segnalato.
5. **Variazioni relative:** "più luminosa" o "alza la temperatura" non vengono trasformate in stato. Segnala invece il valore risultante.
6. **Lo stesso valore due volte:** un aggiornamento identico al precedente viene scartato, quindi piccole modifiche ripetute possono andare perse. Segnala il risultato (`volume: 40`), non una variazione (`volumeDelta: 5`).
