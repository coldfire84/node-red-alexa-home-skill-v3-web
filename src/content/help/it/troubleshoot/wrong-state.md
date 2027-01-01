---
title: L'app mostra lo stato sbagliato
summary: Quando l'app Alexa o Google mostra spenta una luce accesa, o una temperatura vecchia.
order: 3
source: 3
related: state/report-state, reference/state-messages
---

Le app mostrano l'ultimo stato segnalato dal tuo flow. Se è sbagliato, il flow non sta segnalando una modifica.

1. **Segnala stato è attivo** per il dispositivo? Consulta [Segnalare lo stato](/help/state/report-state).
2. **Il nodo di stato riceve la modifica?** Aggiungi un nodo debug prima del nodo di stato. Le modifiche fatte sul dispositivo stesso (il suo pulsante, un timer) richiedono un aggiornamento fuori banda dal tuo flow.
3. **Il messaggio ha il formato giusto?** Deve essere `msg.payload.state` con i nomi e i valori giusti. Consulta i [messaggi di stato](/help/reference/state-messages). Cerca avvisi nella barra laterale di debug di Node-RED: il nodo di stato dice cosa correggere, ad esempio `brightness must be a whole number from 0 to 100; got 500`.
4. **`msg.acknowledge` è true?** Con Auto Acknowledge disattivato, i comandi arrivano con `false` e il loro stato non viene segnalato.
5. **Variazioni relative:** per "più luminosa" o "alza la temperatura", il nodo di stato aggiunge la variazione all'ultimo stato che ha segnalato. La versione 0.6.0 dei nodi Node-RED conserva quello stato quando fai un deploy, e dopo l'avvio di Node-RED usa l'ultimo stato che il servizio ha, una volta ricevuto l'elenco dei dispositivi. Le versioni precedenti non conoscono lo stato dopo un avvio o un deploy. Invia una volta dal tuo flow lo stato reale del dispositivo, e di nuovo dopo ogni modifica fatta sul dispositivo stesso.
6. **Lo stesso valore due volte:** una ripetizione dell'ultimo stato inviato dal tuo flow viene scartata, e gli aggiornamenti a meno di mezzo secondo l'uno dall'altro vengono uniti. Quando puoi, segnala il risultato (`volume: 40`) invece di una variazione (`volumeDelta: 5`), così l'app mostra il valore reale.
