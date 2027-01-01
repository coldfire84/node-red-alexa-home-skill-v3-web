---
title: Statusmeddelanden
summary: De statusnamn och värden som statusnoden accepterar, och vilka gränssnitt som visar status.
order: 2
source: 4
related: state/report-state, troubleshoot/wrong-state
---

Skicka status till en **alexa-smart-home-v3-state**-nod som `msg.payload.state`, med ett eller flera av de här namnen:

| Namn | Värde |
|---|---|
| `power` | `"ON"` eller `"OFF"` |
| `brightness` | ett heltal, 0 till 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | 0 till 360, 0 till 1, 0 till 1 (skicka alla tre) |
| `colorTemperature` | kelvin, ett heltal från 1000 till 10000 |
| `percentage`, `percentageDelta` | ett heltal från 0 till 100, en ändring från -100 till 100 |
| `rangeValue`, `rangeValueDelta` | ett tal |
| `temperature` | ett tal, i enhetens skala |
| `humidity` | ett tal från 0 till 100, den relativa luftfuktigheten (enheter med gränssnittet Luftfuktighet) |
| `thermostatSetPoint`, `targetSetpointDelta` | -100 till 100, ett tal |
| `thermostatMode` | `AUTO`, `COOL`, `ECO`, `EM_HEAT`, `HEAT` eller `OFF`, ett av enhetens lägen |
| `lock` | `"LOCKED"` eller `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` eller `"NOT_DETECTED"` |
| `input` | en ingång, till exempel `HDMI1` |
| `volume`, `volumeDelta`, `mute` | ett heltal från 0 till 100, en ändring från -100 till 100, `"ON"` eller `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } } }
```

Ett meddelande som ditt flöde bygger själv, utan `msg.command`, behöver ingen `msg.acknowledge`: statusnoden behandlar det som bekräftat. Statusnoden använder bara `msg.payload`, plus `msg.command` och `msg.acknowledge` när meddelandet kommer från en kommandonod. Den ignorerar `msg.topic`.

Statusnoden kontrollerar varje värde innan den skickar det. Ett värde utanför de här reglerna skickas inte, och noden varnar med vad som ska rättas, till exempel `brightness must be a whole number from 0 to 100; got 500`. Ett namn som inte finns i listan skickas inte heller. `thermostatMode` `ON` avvisas: rapportera i stället det läge som termostaten är i.

Namnen som slutar på Delta ändrar det sparade värdet, så tjänsten behöver ett värde först.

`percentage` är gränssnittet Procent, till exempel en fläkts hastighet. Det är inte luftfuktighet: skicka `humidity` för det. Version 0.6.0 av Node-RED-noderna krävs för `humidity`.

## Vilka gränssnitt som visar status {#support}

| Gränssnitt | Alexa-appen | Google Home |
|---|---|---|
| Ström, Ljusstyrka, Färg, Färgtemperatur, Lås, Intervall, Termostat, Kontaktsensor | Ja | Ja |
| Procent, Rörelsesensor, Temperatursensor | Ja | Nej |
| Fuktsensor | Ja | Endast termostater |
| Ingång, Högtalare | Nej | Ja |
| Kanal, Uppspelning, Scen, Högtalare (enkel) | Nej | Nej |

Status för Intervall når Google bara för persienner, fläktar och termostater. För en termostat visar Google också rumstemperaturen om du skickar `temperature`, och luftfuktigheten om du även skickar `humidity`.
