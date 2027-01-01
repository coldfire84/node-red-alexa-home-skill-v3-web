---
title: Statusmeldinger
summary: Statusnavnene og verdiene statusnoden godtar, og hvilke grensesnitt som viser status.
order: 2
source: 4
related: state/report-state, troubleshoot/wrong-state
---

Send status til en **alexa-smart-home-v3-state**-node som `msg.payload.state`, med ett eller flere av disse navnene:

| Navn | Verdi |
|---|---|
| `power` | `"ON"` eller `"OFF"` |
| `brightness` | et heltall, 0 til 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | 0 til 360, 0 til 1, 0 til 1 (send alle tre) |
| `colorTemperature` | kelvin, et heltall fra 1000 til 10000 |
| `percentage`, `percentageDelta` | et heltall fra 0 til 100, en endring fra -100 til 100 |
| `rangeValue`, `rangeValueDelta` | et tall |
| `temperature` | et tall, i enhetens skala |
| `humidity` | et tall fra 0 til 100, den relative luftfuktigheten (enheter med grensesnittet Luftfuktighet) |
| `thermostatSetPoint`, `targetSetpointDelta` | -100 til 100, et tall |
| `thermostatMode` | `AUTO`, `COOL`, `ECO`, `EM_HEAT`, `HEAT` eller `OFF`, én av modusene til enheten |
| `lock` | `"LOCKED"` eller `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` eller `"NOT_DETECTED"` |
| `input` | en inngang, for eksempel `HDMI1` |
| `volume`, `volumeDelta`, `mute` | et heltall fra 0 til 100, en endring fra -100 til 100, `"ON"` eller `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } } }
```

En melding som flyten din bygger selv, uten `msg.command`, trenger ingen `msg.acknowledge`: statusnoden behandler den som bekreftet. Statusnoden bruker bare `msg.payload`, pluss `msg.command` og `msg.acknowledge` når meldingen kommer fra en kommandonode. Den ignorerer `msg.topic`.

Statusnoden sjekker hver verdi før den sender den. En verdi utenfor disse reglene blir ikke sendt, og noden advarer med hva som må rettes, for eksempel `brightness must be a whole number from 0 to 100; got 500`. Et navn som ikke står i listen, blir heller ikke sendt. `thermostatMode` `ON` blir avvist: rapporter heller modusen termostaten er i.

Navnene som slutter på Delta, endrer den lagrede verdien, så tjenesten trenger en verdi først.

`percentage` er grensesnittet Prosent, for eksempel hastigheten til en vifte. Det er ikke luftfuktighet: send `humidity` for det. `humidity` krever versjon 0.6.0 av Node-RED-nodene.

## Hvilke grensesnitt som viser status {#support}

| Grensesnitt | Alexa-appen | Google Home |
|---|---|---|
| Strøm, Lysstyrke, Farge, Fargetemperatur, Lås, Område, Termostat, Kontaktsensor | Ja | Ja |
| Prosent, Bevegelsessensor, Temperatursensor | Ja | Nei |
| Fuktighetssensor | Ja | Bare termostater |
| Inngang, Høyttaler | Nei | Ja |
| Kanal, Avspilling, Scene, Høyttaler (enkel) | Nei | Nei |

Status for Område når bare fram til Google for persienner, vifter og termostater. For en termostat viser Google også romtemperaturen hvis du sender `temperature`, og luftfuktigheten hvis du også sender `humidity`.
