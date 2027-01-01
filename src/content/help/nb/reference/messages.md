---
title: Meldinger for hvert grensesnitt
summary: Hva msg.command og msg.payload inneholder for hver kommando.
order: 1
source: 6
related: reference/state-messages, devices/types
---

Hver melding fra en **alexa-smart-home-v3**-node har `msg.command` (kommandoen) og `msg.payload` (verdien), likt for Alexa og Google overalt der begge sender kommandoen. Den har også `msg.name` (navnet på enheten), `msg.topic` (innstillingen Topic på noden, tom med mindre du angir en) og `msg.acknowledge`.

Meldinger fra Alexa har også `msg.extraInfo`, som vanligvis er tom. Meldinger fra Google har `msg.params`, som inneholder Googles egne parametere. Behold `msg._messageId`, `msg._endpointId` og `msg._confId` hvis du sender meldingen til en svarnode.

| Grensesnitt | msg.command | msg.payload | Fra |
|---|---|---|---|
| Strøm | `TurnOn`, `TurnOff` | `"ON"`, `"OFF"` | Begge |
| Lysstyrke | `SetBrightness` | 0 til 100 | Begge |
| Lysstyrke | `AdjustBrightness` | -100 til 100 | Alexa |
| Farge | `SetColor` | `{ hue: 0-360, saturation: 0-1, brightness: 0-1 }` | Begge |
| Fargetemperatur | `SetColorTemperature` | kelvin, for eksempel 2700 | Begge |
| Fargetemperatur | `IncreaseColorTemperature`, `DecreaseColorTemperature` | det samme som msg.command | Alexa |
| Prosent | `SetPercentage`, `AdjustPercentage` | 0 til 100, -100 til 100 | Alexa |
| Område | `SetRangeValue` | 0 til 100 (persienner), 0 til 10 (andre); vifter i Google `"S1"` til `"S10"` | Begge |
| Område | `AdjustRangeValue` | en endring, for eksempel -10 | Alexa |
| Termostat | `SetTargetTemperature` | en temperatur | Begge |
| Termostat | `AdjustTargetTemperature` | en endring, for eksempel 1 eller -1 | Alexa |
| Termostat | `SetThermostatMode` | `AUTO`, `COOL`, `HEAT`, `ECO`, `OFF`, `ON` (Google) | Begge |
| Lås | `Lock`, `Unlock` | det samme som msg.command | Begge |
| Scene | `Activate` | `"ON"` | Begge |
| Scene | `Deactivate` | `"OFF"` | Begge |
| Inngang | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Begge |
| Kanal | `ChangeChannel` | `"101"` eller et navn som `"BBC 1"` | Begge |
| Kanal | `SkipChannels` | hvor mange kanaler det skal byttes, for eksempel 1 eller -1 | Begge |
| Avspilling | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | det samme som msg.command | Begge |
| Høyttaler | `SetVolume` | 0 til 100 | Begge |
| Høyttaler | `AdjustVolume` | en endring, for eksempel 10 eller -10; fra Google et antall trinn | Begge |
| Høyttaler (enkel) | `AdjustVolume` | et antall trinn, for eksempel 10 eller -10 | Alexa |
| Høyttaler | `SetMute` | `"ON"`, `"OFF"` | Begge |
| Høyttaler (enkel) | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Temperaturer for termostater kommer fram i enhetens egen skala, fra begge, og kommandoene har også `msg.temperatureScale`: `CELSIUS` eller `FAHRENHEIT`. En forespørsel i den andre skalaen blir regnet om først. En Fahrenheit-termostat som brukes med Google, krever versjon 0.6.0 av Node-RED-nodene for å få riktig merking.

- `ON` kommer bare fra Google. Den ber termostaten gå tilbake til modusen den hadde før den ble slått av. Statusnoden godtar ikke `ON` som status: sett oppvarmingen tilbake til den siste modusen, og rapporter den modusen, for eksempel `HEAT`. Se [termostater](/help/recipes/thermostats#on).
- Google sender Avspilling som `Play`, `Pause`, `Stop`, `Next` og `Previous`.
- Google bytter kanal etter nummer. Alexa gir også navnet på kanalen.
- Nodene sender `Deactivate` videre når Alexa eller Google sender den. Denne tjenesten setter opp scener som scener som ikke kan slås av, så den kommer vanligvis ikke.
- Googles forespørsel om å gå tilbake til forrige kanal (`returnChannel`) støttes ikke: den blir besvart som mislykket.
- En kommando som nodene ikke støtter, blir besvart som mislykket med en gang, og noden viser en advarsel som nevner den.

Et eksempel, for "Alexa, set Bedroom Light to 80%":

```json
{
  "topic": "",
  "name": "Bedroom Light",
  "command": "SetBrightness",
  "payload": 80,
  "acknowledge": true,
  "extraInfo": {}
}
```
