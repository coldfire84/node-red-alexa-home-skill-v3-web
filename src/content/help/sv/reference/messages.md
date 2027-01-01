---
title: Meddelanden för varje gränssnitt
summary: Vad msg.command och msg.payload innehåller för varje kommando.
order: 1
source: 6
related: reference/state-messages, devices/types
---

Varje meddelande från en **alexa-smart-home-v3**-nod har `msg.command` (kommandot) och `msg.payload` (dess värde), likadant för Alexa och Google överallt där båda skickar kommandot. Det har också `msg.name` (enhetens namn), `msg.topic` (nodens inställning Topic, tom om du inte anger en) och `msg.acknowledge`.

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
| Scen | `Deactivate` | `"OFF"` | Båda |
| Ingång | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Båda |
| Kanal | `ChangeChannel` | `"101"` eller ett namn som `"BBC 1"` | Båda |
| Kanal | `SkipChannels` | hur många kanaler som ska bytas, till exempel 1 eller -1 | Båda |
| Uppspelning | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | samma som msg.command | Båda |
| Högtalare | `SetVolume` | 0 till 100 | Båda |
| Högtalare | `AdjustVolume` | en ändring, till exempel 10 eller -10; från Google ett antal steg | Båda |
| Högtalare (enkel) | `AdjustVolume` | ett antal steg, till exempel 10 eller -10 | Alexa |
| Högtalare | `SetMute` | `"ON"`, `"OFF"` | Båda |
| Högtalare (enkel) | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Termostattemperaturer kommer fram i enhetens egen skala, från båda, och kommandona har också `msg.temperatureScale`: `CELSIUS` eller `FAHRENHEIT`. En begäran i den andra skalan räknas först om. En Fahrenheit-termostat som används med Google kräver version 0.6.0 av Node-RED-noderna för rätt märkning.

- `ON` kommer bara från Google. Det ber termostaten att gå tillbaka till det läge den hade innan den stängdes av. Statusnoden accepterar inte `ON` som status: ställ tillbaka din värme till dess senaste läge och rapportera det läget, till exempel `HEAT`. Se [termostater](/help/recipes/thermostats#on).
- Google skickar Uppspelning som `Play`, `Pause`, `Stop`, `Next` och `Previous`.
- Google byter kanal efter nummer. Alexa ger också kanalens namn.
- Noderna skickar vidare `Deactivate` när Alexa eller Google skickar det. Den här tjänsten skapar scener som inte går att stänga av, så det kommer normalt inte.
- Googles begäran om att gå tillbaka till förra kanalen (`returnChannel`) stöds inte: den besvaras som misslyckad.
- Ett kommando som noderna inte stöder besvaras direkt som misslyckat, och noden visar en varning som nämner det.

Ett exempel, för "Alexa, set Bedroom Light to 80%":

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
