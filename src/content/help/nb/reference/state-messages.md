---
title: Statusmeldinger
summary: Statusnavnene og verdiene statusnoden godtar, og hvilke grensesnitt som viser status.
order: 2
source: 1
related: state/report-state, troubleshoot/wrong-state
---

Send status til en **alexa-smart-home-v3-state**-node som `msg.payload.state`, med ett eller flere av disse navnene:

| Navn | Verdi |
|---|---|
| `power` | `"ON"` eller `"OFF"` |
| `brightness` | 0 til 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | 0 til 360, 0 til 1, 0 til 1 (send alle tre) |
| `colorTemperature` | kelvin |
| `percentage`, `percentageDelta` | 0 til 100, -100 til 100 |
| `rangeValue`, `rangeValueDelta` | et tall |
| `temperature` | et tall, i enhetens skala |
| `thermostatSetPoint`, `targetSetpointDelta` | et tall |
| `thermostatMode` | én av modusene til enheten, med store bokstaver: `HEAT` |
| `lock` | `"LOCKED"` eller `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` eller `"NOT_DETECTED"` |
| `input` | en inngang, for eksempel `HDMI1` |
| `volume`, `volumeDelta`, `mute` | et tall, en endring, `"ON"` eller `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } }, "acknowledge": true }
```

Navnene som slutter på Delta, endrer den lagrede verdien, så tjenesten trenger en verdi først.

## Hvilke grensesnitt som viser status {#support}

| Grensesnitt | Alexa-appen | Google Home |
|---|---|---|
| Strøm, Lysstyrke, Farge, Fargetemperatur, Lås, Område, Termostat | Ja | Ja |
| Prosent, Kontaktsensor, Bevegelsessensor, Temperatursensor | Ja | Nei |
| Inngang, Høyttaler | Nei | Ja |
| Kanal, Avspilling, Scene, Høyttaler (enkel) | Nei | Nei |

Status for Område når bare fram til Google for persienner, vifter og termostater. For en termostat viser Google også romtemperaturen hvis du sender `temperature`.
