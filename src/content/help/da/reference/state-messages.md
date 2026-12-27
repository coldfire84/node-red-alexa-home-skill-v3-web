---
title: Statusbeskeder
summary: De statusnavne og værdier, som status-noden accepterer, og hvilke grænseflader der viser status.
order: 2
source: 1
related: state/report-state, troubleshoot/wrong-state
---

Send status til en **alexa-smart-home-v3-state**-node som `msg.payload.state` med et eller flere af disse navne:

| Navn | Værdi |
|---|---|
| `power` | `"ON"` eller `"OFF"` |
| `brightness` | 0 til 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | 0 til 360, 0 til 1, 0 til 1 (send alle tre) |
| `colorTemperature` | kelvin |
| `percentage`, `percentageDelta` | 0 til 100, -100 til 100 |
| `rangeValue`, `rangeValueDelta` | et tal |
| `temperature` | et tal i enhedens skala |
| `thermostatSetPoint`, `targetSetpointDelta` | et tal |
| `thermostatMode` | en af enhedens tilstande, med store bogstaver: `HEAT` |
| `lock` | `"LOCKED"` eller `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` eller `"NOT_DETECTED"` |
| `input` | en indgang, for eksempel `HDMI1` |
| `volume`, `volumeDelta`, `mute` | et tal, en ændring, `"ON"` eller `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } }, "acknowledge": true }
```

Navnene, der ender på Delta, ændrer den gemte værdi, så tjenesten skal have en værdi først.

## Hvilke grænseflader der viser status {#support}

| Grænseflade | Alexa-appen | Google Home |
|---|---|---|
| Tænd/sluk, Lysstyrke, Farve, Farvetemperatur, Lås, Interval, Termostat | Ja | Ja |
| Procent, Kontaktsensor, Bevægelsessensor, Temperatursensor | Ja | Nej |
| Indgang, Højttaler | Nej | Ja |
| Kanal, Afspilning, Scene, Højttaler (simpel) | Nej | Nej |

Status for Interval når kun frem til Google for persienner, ventilatorer og termostater. For en termostat viser Google også rumtemperaturen, hvis du sender `temperature`.
