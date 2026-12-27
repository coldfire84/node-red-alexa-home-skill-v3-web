---
title: Messaggi di stato
summary: I nomi e i valori di stato che il nodo di stato accetta, e quali interfacce mostrano uno stato.
order: 2
source: 1
related: state/report-state, troubleshoot/wrong-state
---

Invia lo stato a un nodo **alexa-smart-home-v3-state** come `msg.payload.state`, con uno o più di questi nomi:

| Nome | Valore |
|---|---|
| `power` | `"ON"` o `"OFF"` |
| `brightness` | da 0 a 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | da 0 a 360, da 0 a 1, da 0 a 1 (invia tutti e tre) |
| `colorTemperature` | kelvin |
| `percentage`, `percentageDelta` | da 0 a 100, da -100 a 100 |
| `rangeValue`, `rangeValueDelta` | un numero |
| `temperature` | un numero, nella scala del dispositivo |
| `thermostatSetPoint`, `targetSetpointDelta` | un numero |
| `thermostatMode` | una delle modalità del dispositivo, in maiuscolo: `HEAT` |
| `lock` | `"LOCKED"` o `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` o `"NOT_DETECTED"` |
| `input` | un ingresso, ad esempio `HDMI1` |
| `volume`, `volumeDelta`, `mute` | un numero, una variazione, `"ON"` o `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } }, "acknowledge": true }
```

I nomi che finiscono con Delta modificano il valore memorizzato, quindi il servizio ha bisogno prima di un valore.

## Quali interfacce mostrano uno stato {#support}

| Interfaccia | App Alexa | Google Home |
|---|---|---|
| Accensione, Luminosità, Colore, Temperatura colore, Serratura, Intervallo, Termostato | Sì | Sì |
| Percentuale, Sensore di contatto, Sensore di movimento, Sensore di temperatura | Sì | No |
| Ingresso, Altoparlante | No | Sì |
| Canale, Riproduzione, Scena, Altoparlante (base) | No | No |

Lo stato dell'intervallo arriva a Google solo per tende, ventilatori e termostati. Per un termostato Google mostra anche la temperatura della stanza se invii `temperature`.
