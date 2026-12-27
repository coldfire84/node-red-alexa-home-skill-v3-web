---
title: Statusmeddelanden
summary: De statusnamn och värden som statusnoden accepterar, och vilka gränssnitt som visar status.
order: 2
source: 1
related: state/report-state, troubleshoot/wrong-state
---

Skicka status till en **alexa-smart-home-v3-state**-nod som `msg.payload.state`, med ett eller flera av de här namnen:

| Namn | Värde |
|---|---|
| `power` | `"ON"` eller `"OFF"` |
| `brightness` | 0 till 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | 0 till 360, 0 till 1, 0 till 1 (skicka alla tre) |
| `colorTemperature` | kelvin |
| `percentage`, `percentageDelta` | 0 till 100, -100 till 100 |
| `rangeValue`, `rangeValueDelta` | ett tal |
| `temperature` | ett tal, i enhetens skala |
| `thermostatSetPoint`, `targetSetpointDelta` | ett tal |
| `thermostatMode` | ett av enhetens lägen, med versaler: `HEAT` |
| `lock` | `"LOCKED"` eller `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` eller `"NOT_DETECTED"` |
| `input` | en ingång, till exempel `HDMI1` |
| `volume`, `volumeDelta`, `mute` | ett tal, en ändring, `"ON"` eller `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } }, "acknowledge": true }
```

Namnen som slutar på Delta ändrar det sparade värdet, så tjänsten behöver ett värde först.

## Vilka gränssnitt som visar status {#support}

| Gränssnitt | Alexa-appen | Google Home |
|---|---|---|
| Ström, Ljusstyrka, Färg, Färgtemperatur, Lås, Intervall, Termostat | Ja | Ja |
| Procent, Kontaktsensor, Rörelsesensor, Temperatursensor | Ja | Nej |
| Ingång, Högtalare | Nej | Ja |
| Kanal, Uppspelning, Scen, Högtalare (enkel) | Nej | Nej |

Status för Intervall når Google bara för persienner, fläktar och termostater. För en termostat visar Google också rumstemperaturen om du skickar `temperature`.
