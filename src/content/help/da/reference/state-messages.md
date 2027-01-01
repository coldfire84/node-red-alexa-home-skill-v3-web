---
title: Statusbeskeder
summary: De statusnavne og værdier, som status-noden accepterer, og hvilke grænseflader der viser status.
order: 2
source: 4
related: state/report-state, troubleshoot/wrong-state
---

Send status til en **alexa-smart-home-v3-state**-node som `msg.payload.state` med et eller flere af disse navne:

| Navn | Værdi |
|---|---|
| `power` | `"ON"` eller `"OFF"` |
| `brightness` | et helt tal, 0 til 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | 0 til 360, 0 til 1, 0 til 1 (send alle tre) |
| `colorTemperature` | kelvin, et helt tal fra 1000 til 10000 |
| `percentage`, `percentageDelta` | et helt tal fra 0 til 100, en ændring fra -100 til 100 |
| `rangeValue`, `rangeValueDelta` | et tal |
| `temperature` | et tal i enhedens skala |
| `humidity` | et tal fra 0 til 100, den relative luftfugtighed (enheder med grænsefladen Luftfugtighed) |
| `thermostatSetPoint`, `targetSetpointDelta` | -100 til 100, et tal |
| `thermostatMode` | `AUTO`, `COOL`, `ECO`, `EM_HEAT`, `HEAT` eller `OFF`, en af enhedens tilstande |
| `lock` | `"LOCKED"` eller `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` eller `"NOT_DETECTED"` |
| `input` | en indgang, for eksempel `HDMI1` |
| `volume`, `volumeDelta`, `mute` | et helt tal fra 0 til 100, en ændring fra -100 til 100, `"ON"` eller `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } } }
```

En besked, som dit flow selv bygger, uden `msg.command`, behøver ingen `msg.acknowledge`: status-noden behandler den som bekræftet. Status-noden bruger kun `msg.payload` plus `msg.command` og `msg.acknowledge`, når beskeden kommer fra en kommando-node. Den ignorerer `msg.topic`.

Status-noden tjekker hver værdi, før den sender den. En værdi uden for disse regler bliver ikke sendt, og noden advarer med, hvad der skal rettes, for eksempel `brightness must be a whole number from 0 to 100; got 500`. Et navn, der ikke er på listen, bliver heller ikke sendt. `thermostatMode` `ON` bliver afvist: meld i stedet den tilstand, termostaten er i.

Navnene, der ender på Delta, ændrer den gemte værdi, så tjenesten skal have en værdi først.

`percentage` er grænsefladen Procent, for eksempel en ventilators hastighed. Det er ikke luftfugtighed: send `humidity` til det. Version 0.6.0 af Node-RED-noderne kræves til `humidity`.

## Hvilke grænseflader der viser status {#support}

| Grænseflade | Alexa-appen | Google Home |
|---|---|---|
| Tænd/sluk, Lysstyrke, Farve, Farvetemperatur, Lås, Interval, Termostat, Kontaktsensor | Ja | Ja |
| Procent, Bevægelsessensor, Temperatursensor | Ja | Nej |
| Fugtighedssensor | Ja | Kun termostater |
| Indgang, Højttaler | Nej | Ja |
| Kanal, Afspilning, Scene, Højttaler (simpel) | Nej | Nej |

Status for Interval når kun frem til Google for persienner, ventilatorer og termostater. For en termostat viser Google også rumtemperaturen, hvis du sender `temperature`, og luftfugtigheden, hvis du også sender `humidity`.
