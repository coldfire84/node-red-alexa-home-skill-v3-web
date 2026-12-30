---
title: Meldinger for hvert grensesnitt
summary: Hva msg.command og msg.payload inneholder for hver kommando.
order: 1
source: 2
related: reference/state-messages, devices/types
---

Hver melding fra en **alexa-smart-home-v3**-node har `msg.command` (kommandoen) og `msg.payload` (verdien), likt for Alexa og Google overalt der begge sender kommandoen. Den har også `msg.name` (navnet på enheten) og `msg.acknowledge`.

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
| Inngang | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Alexa |
| Kanal | `ChangeChannel` | `"101"` eller et navn som `"BBC 1"` | Alexa |
| Avspilling | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | det samme som msg.command | Alexa |
| Høyttaler | `SetVolume` | 0 til 100 | Begge |
| Høyttaler, Høyttaler (enkel) | `AdjustVolume` | en endring; trinn for Høyttaler (enkel) | Alexa |
| Høyttaler | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Termostatkommandoer fra Alexa har også `msg.temperatureScale` (`CELSIUS` eller `FAHRENHEIT`). Termostatkommandoer fra Google er alltid i grader Celsius.

Et eksempel, for "Alexa, set Bedroom Light to 80%":

```json
{
  "name": "Bedroom Light",
  "command": "SetBrightness",
  "payload": 80,
  "acknowledge": true,
  "extraInfo": {}
}
```
