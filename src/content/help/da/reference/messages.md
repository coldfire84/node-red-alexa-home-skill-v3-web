---
title: Beskeder for hver grænseflade
summary: Hvad msg.command og msg.payload indeholder for hver kommando.
order: 1
source: 6
related: reference/state-messages, devices/types
---

Hver besked fra en **alexa-smart-home-v3**-node har `msg.command` (kommandoen) og `msg.payload` (dens værdi), ens for Alexa og Google overalt, hvor begge sender kommandoen. Den har også `msg.name` (enhedens navn), `msg.topic` (nodens indstilling Topic, tom, medmindre du angiver en) og `msg.acknowledge`.

Beskeder fra Alexa har også `msg.extraInfo`, der som regel er tom. Beskeder fra Google har `msg.params`, som indeholder Googles egne parametre. Behold `msg._messageId`, `msg._endpointId` og `msg._confId`, hvis du sender beskeden til en svar-node.

| Grænseflade | msg.command | msg.payload | Fra |
|---|---|---|---|
| Tænd/sluk | `TurnOn`, `TurnOff` | `"ON"`, `"OFF"` | Begge |
| Lysstyrke | `SetBrightness` | 0 til 100 | Begge |
| Lysstyrke | `AdjustBrightness` | -100 til 100 | Alexa |
| Farve | `SetColor` | `{ hue: 0-360, saturation: 0-1, brightness: 0-1 }` | Begge |
| Farvetemperatur | `SetColorTemperature` | kelvin, for eksempel 2700 | Begge |
| Farvetemperatur | `IncreaseColorTemperature`, `DecreaseColorTemperature` | det samme som msg.command | Alexa |
| Procent | `SetPercentage`, `AdjustPercentage` | 0 til 100, -100 til 100 | Alexa |
| Interval | `SetRangeValue` | 0 til 100 (persienner), 0 til 10 (andre); ventilatorer i Google `"S1"` til `"S10"` | Begge |
| Interval | `AdjustRangeValue` | en ændring, for eksempel -10 | Alexa |
| Termostat | `SetTargetTemperature` | en temperatur | Begge |
| Termostat | `AdjustTargetTemperature` | en ændring, for eksempel 1 eller -1 | Alexa |
| Termostat | `SetThermostatMode` | `AUTO`, `COOL`, `HEAT`, `ECO`, `OFF`, `ON` (Google) | Begge |
| Lås | `Lock`, `Unlock` | det samme som msg.command | Begge |
| Scene | `Activate` | `"ON"` | Begge |
| Scene | `Deactivate` | `"OFF"` | Begge |
| Indgang | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Begge |
| Kanal | `ChangeChannel` | `"101"` eller et navn som `"BBC 1"` | Begge |
| Kanal | `SkipChannels` | hvor mange kanaler der skal skiftes, for eksempel 1 eller -1 | Begge |
| Afspilning | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | det samme som msg.command | Begge |
| Højttaler | `SetVolume` | 0 til 100 | Begge |
| Højttaler | `AdjustVolume` | en ændring, for eksempel 10 eller -10; fra Google et antal trin | Begge |
| Højttaler (simpel) | `AdjustVolume` | et antal trin, for eksempel 10 eller -10 | Alexa |
| Højttaler | `SetMute` | `"ON"`, `"OFF"` | Begge |
| Højttaler (simpel) | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Termostattemperaturer kommer frem i enhedens egen skala, fra begge, og kommandoerne har også `msg.temperatureScale`: `CELSIUS` eller `FAHRENHEIT`. En anmodning i den anden skala omregnes først. En Fahrenheit-termostat, der bruges med Google, kræver version 0.6.0 af Node-RED-noderne for at få den rigtige mærkning.

- `ON` kommer kun fra Google. Den beder termostaten om at gå tilbage til den tilstand, den havde, før den blev slukket. Status-noden accepterer ikke `ON` som status: sæt din varme tilbage til dens seneste tilstand, og meld den tilstand, for eksempel `HEAT`. Se [termostater](/help/recipes/thermostats#on).
- Google sender Afspilning som `Play`, `Pause`, `Stop`, `Next` og `Previous`.
- Google skifter kanal efter nummer. Alexa giver også kanalens navn.
- Noderne sender `Deactivate` videre, når Alexa eller Google sender den. Denne tjeneste opretter scener som nogle, der ikke kan slukkes, så den kommer normalt ikke.
- Googles anmodning om at gå tilbage til den seneste kanal (`returnChannel`) understøttes ikke: den besvares som mislykket.
- En kommando, som noderne ikke understøtter, besvares med det samme som mislykket, og noden viser en advarsel, der nævner den.

Et eksempel for "Alexa, set Bedroom Light to 80%":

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
