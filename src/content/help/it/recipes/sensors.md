---
title: "Sensori: temperatura, umidità, movimento e contatto"
summary: Invia le letture dei sensori ad Alexa e Google, per chiederle o per avviare routine di Alexa.
order: 6
source: 4
related: state/report-state, reference/state-messages
---

**Tipi di dispositivo:** Sensore di temperatura/umidità, Sensore di movimento, Sensore di contatto, ognuno con l'interfaccia dallo stesso nome. Aggiungi l'interfaccia **Umidità** a un sensore di temperatura che legge anche l'umidità. Attiva **Segnala stato** per ognuno.
I sensori non ricevono comandi: il tuo flow invia le loro letture a un nodo di stato.

## Cosa puoi dire {#say}

```say
"Alexa, che temperatura c'è in soggiorno?"
"Alexa, Porta sul retro è aperta?"
```

Amazon non elenca richieste vocali per l'umidità: Alexa riceve la lettura, e l'app Alexa la mostra insieme al dispositivo.

Un sensore di movimento o di contatto può anche avviare una routine di Alexa: nell'app Alexa crea una routine e scegli il sensore in **Smart Home** quando imposti cosa la avvia.

## In Google Home {#google}

Google mostra i sensori di temperatura, umidità, movimento e contatto nell'app Google Home, con le loro letture. Un sensore di movimento viene mostrato come occupato o non occupato.

```say
"Hey Google, che temperatura c'è in soggiorno?"
```

Un nuovo sensore mostra una lettura solo dopo che il tuo flow ne ha inviata una. Fino ad allora Google lo mostra come non pronto.

## Il flow {#flow}

Tre righe, una per sensore. Ognuna ascolta un topic Tasmota e invia la lettura al nodo di stato di quel sensore. Scegli un dispositivo diverso in ogni nodo di stato. La prima riga invia anche l'umidità quando il sensore la legge.

```flow sensors
```

## Cosa inviare {#state}

| Sensore | Stato da inviare |
|---|---|
| Temperatura | `{ "temperature": 21.5 }` nella scala del dispositivo |
| Umidità | `{ "humidity": 48 }`, l'umidità relativa da 0 a 100 (richiede i nodi Node-RED 0.6.0) |
| Movimento | `{ "motion": "DETECTED" }` o `"NOT_DETECTED"` |
| Contatto | `{ "contact": "DETECTED" }` (aperto) o `"NOT_DETECTED"` (chiuso) |

Amazon chiede almeno 30 secondi tra il `DETECTED` e il `NOT_DETECTED` di un sensore di movimento (consulta [Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html)). Molti sensori aspettano già così a lungo da soli. Se il tuo torna prima, trattieni `NOT_DETECTED` nel tuo flow, ad esempio con un nodo trigger.

Per la maggior parte delle automazioni Node-RED stesso è più rapido e affidabile di una routine di Alexa: usa Alexa quando vuoi che parli o che controlli dispositivi che conosce solo lei.
