---
title: Meddelanden för varje gränssnitt
summary: Vad msg.command och msg.payload innehåller för varje kommando.
order: 1
source: 2
related: reference/state-messages, devices/types
---

Varje meddelande från en **alexa-smart-home-v3**-nod har `msg.command` (kommandot) och `msg.payload` (dess värde), likadant för Alexa och Google överallt där båda skickar kommandot. Det har också `msg.name` (enhetens namn) och `msg.acknowledge`.

Meddelanden från Alexa har också `msg.extraInfo`, som oftast är tomt. Meddelanden från Google har `msg.params`, som innehåller Googles egna parametrar. Behåll `msg._messageId`, `msg._endpointId` och `msg._confId` om du skickar meddelandet till en svarsnod.

| Gränssnitt | msg.command | msg.payload | Från |
|---|---|---|---|
| Ström | `TurnOn`, `TurnOff` | `"ON"`, `"OFF"` | Båda |
| Ljusstyrka | `SetBrightness` | 0 till 100 | Båda |
| Ljusstyrka | `AdjustBrightness` | -100 till 100 | Alexa |
| Färg | `SetColor` | `{ hue: 0-360, saturation: 0-1, brightness: 0-1 }` | Båda |
| Färgtemperatur | `SetColorTemperature` | kelvin, till exempel 2700 | Båda |
| Färgtemperatur | `IncreaseColorTemperature`, `DecreaseColorTemperature` | samma som msg.command | Alexa |
| Procent | `SetPercentage`, `AdjustPercentage` | 0 till 100, -100 till 100 | Alexa |
| Intervall | `SetRangeValue` | 0 till 100 (persienner), 0 till 10 (övriga); fläktar i Google `"S1"` till `"S10"` | Båda |
| Intervall | `AdjustRangeValue` | en ändring, till exempel -10 | Alexa |
| Termostat | `SetTargetTemperature` | en temperatur | Båda |
| Termostat | `AdjustTargetTemperature` | en ändring, till exempel 1 eller -1 | Alexa |
| Termostat | `SetThermostatMode` | `AUTO`, `COOL`, `HEAT`, `ECO`, `OFF`, `ON` (Google) | Båda |
| Lås | `Lock`, `Unlock` | samma som msg.command | Båda |
| Scen | `Activate` | `"ON"` | Båda |
| Ingång | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Alexa |
| Kanal | `ChangeChannel` | `"101"` eller ett namn som `"BBC 1"` | Alexa |
| Uppspelning | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | samma som msg.command | Alexa |
| Högtalare | `SetVolume` | 0 till 100 | Båda |
| Högtalare, Högtalare (enkel) | `AdjustVolume` | en ändring; steg för Högtalare (enkel) | Alexa |
| Högtalare | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Termostatkommandon från Alexa har också `msg.temperatureScale` (`CELSIUS` eller `FAHRENHEIT`). Termostatkommandon från Google är alltid i grader Celsius.

Ett exempel, för "Alexa, set Bedroom Light to 80%":

```json
{
  "name": "Bedroom Light",
  "command": "SetBrightness",
  "payload": 80,
  "acknowledge": true,
  "extraInfo": {}
}
```
