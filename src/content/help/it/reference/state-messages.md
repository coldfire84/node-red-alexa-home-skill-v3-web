---
title: Messaggi di stato
summary: I nomi e i valori di stato che il nodo di stato accetta, e quali interfacce mostrano uno stato.
order: 2
source: 4
related: state/report-state, troubleshoot/wrong-state
---

Invia lo stato a un nodo **alexa-smart-home-v3-state** come `msg.payload.state`, con uno o più di questi nomi:

| Nome | Valore |
|---|---|
| `power` | `"ON"` o `"OFF"` |
| `brightness` | un numero intero, da 0 a 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | da 0 a 360, da 0 a 1, da 0 a 1 (invia tutti e tre) |
| `colorTemperature` | kelvin, un numero intero da 1000 a 10000 |
| `percentage`, `percentageDelta` | un numero intero da 0 a 100, una variazione da -100 a 100 |
| `rangeValue`, `rangeValueDelta` | un numero |
| `temperature` | un numero, nella scala del dispositivo |
| `humidity` | un numero da 0 a 100, l'umidità relativa (dispositivi con l'interfaccia Umidità) |
| `thermostatSetPoint`, `targetSetpointDelta` | da -100 a 100, un numero |
| `thermostatMode` | `AUTO`, `COOL`, `ECO`, `EM_HEAT`, `HEAT` o `OFF`, una delle modalità del dispositivo |
| `lock` | `"LOCKED"` o `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` o `"NOT_DETECTED"` |
| `input` | un ingresso, ad esempio `HDMI1` |
| `volume`, `volumeDelta`, `mute` | un numero intero da 0 a 100, una variazione da -100 a 100, `"ON"` o `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } } }
```

Un messaggio costruito dal tuo flow, senza `msg.command`, non ha bisogno di `msg.acknowledge`: il nodo di stato lo tratta come confermato. Il nodo di stato usa solo `msg.payload`, più `msg.command` e `msg.acknowledge` quando il messaggio arriva da un nodo di comando. Ignora `msg.topic`.

Il nodo di stato controlla ogni valore prima di inviarlo. Un valore fuori da queste regole non viene inviato, e il nodo mostra un avviso con cosa correggere, ad esempio `brightness must be a whole number from 0 to 100; got 500`. Anche un nome che non è nell'elenco non viene inviato. `thermostatMode` `ON` viene rifiutato: segnala invece la modalità in cui si trova il termostato.

I nomi che finiscono con Delta modificano il valore memorizzato, quindi il servizio ha bisogno prima di un valore.

`percentage` è l'interfaccia Percentuale, ad esempio la velocità di un ventilatore. Non è l'umidità: per quella invia `humidity`. Per `humidity` serve la versione 0.6.0 dei nodi Node-RED.

## Quali interfacce mostrano uno stato {#support}

| Interfaccia | App Alexa | Google Home |
|---|---|---|
| Accensione, Luminosità, Colore, Temperatura colore, Serratura, Intervallo, Termostato, Sensore di contatto | Sì | Sì |
| Percentuale, Sensore di movimento, Sensore di temperatura | Sì | No |
| Sensore di umidità | Sì | Solo termostati |
| Ingresso, Altoparlante | No | Sì |
| Canale, Riproduzione, Scena, Altoparlante (base) | No | No |

Lo stato dell'intervallo arriva a Google solo per tende, ventilatori e termostati. Per un termostato Google mostra anche la temperatura della stanza se invii `temperature`, e l'umidità se invii anche `humidity`.
