---
title: Kiekvienos sąsajos pranešimai
summary: Ką kiekvienai komandai turi msg.command ir msg.payload.
order: 1
source: 1
related: reference/state-messages, devices/types
---

Kiekviename mazgo **alexa-smart-home-v3** pranešime yra `msg.command` (komanda) ir `msg.payload` (jos reikšmė), vienodi Alexa ir Google, kai abi siunčia tą komandą. Jame taip pat yra `msg.name` (įrenginio pavadinimas) ir `msg.acknowledge`.

Alexa pranešimuose dar yra `msg.extraInfo`, kuris paprastai būna tuščias. Google pranešimuose yra `msg.params`, kuriame yra pačios Google parametrai. Jei pranešimą siunčiate atsakymo mazgui, išsaugokite `msg._messageId`, `msg._endpointId` ir `msg._confId`.

| Sąsaja | msg.command | msg.payload | Iš ko |
|---|---|---|---|
| Maitinimas | `TurnOn`, `TurnOff` | `"ON"`, `"OFF"` | Abi |
| Ryškumas | `SetBrightness` | nuo 0 iki 100 | Abi |
| Ryškumas | `AdjustBrightness` | nuo -100 iki 100 | Alexa |
| Spalva | `SetColor` | `{ hue: 0-360, saturation: 0-1, brightness: 0-1 }` | Abi |
| Spalvos temperatūra | `SetColorTemperature` | kelvinai, pavyzdžiui, 2700 | Abi |
| Spalvos temperatūra | `IncreaseColorTemperature`, `DecreaseColorTemperature` | tas pats kaip msg.command | Alexa |
| Procentai | `SetPercentage`, `AdjustPercentage` | nuo 0 iki 100, nuo -100 iki 100 | Alexa |
| Diapazonas | `SetRangeValue` | nuo 0 iki 100 (žaliuzės), nuo 0 iki 10 (kiti); Google ventiliatoriai nuo `"S1"` iki `"S10"` | Abi |
| Diapazonas | `AdjustRangeValue` | pokytis, pavyzdžiui, -10 | Alexa |
| Termostatas | `SetTargetTemperature` | temperatūra | Abi |
| Termostatas | `AdjustTargetTemperature` | pokytis, pavyzdžiui, 1 arba -1 | Alexa |
| Termostatas | `SetThermostatMode` | `AUTO`, `COOL`, `HEAT`, `ECO`, `OFF`, `ON` (Google) | Abi |
| Užraktas | `Lock`, `Unlock` | tas pats kaip msg.command | Abi |
| Scena | `Activate` | `"ON"` | Abi |
| Įvestis | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Alexa |
| Kanalas | `ChangeChannel` | `"101"` arba pavadinimas, pavyzdžiui, `"BBC 1"` | Alexa |
| Atkūrimas | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | tas pats kaip msg.command | Alexa |
| Garsiakalbis | `SetVolume` | nuo 0 iki 100 | Abi |
| Garsiakalbis, Garsiakalbis (paprastas) | `AdjustVolume` | pokytis; Garsiakalbis (paprastas) žingsniais | Alexa |
| Garsiakalbis | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Alexa termostato komandose taip pat yra `msg.temperatureScale` (`CELSIUS` arba `FAHRENHEIT`). Google termostato komandos visada būna Celsijaus laipsniais.

Pavyzdys frazei „Alexa, set Bedroom Light to 80%“:

```json
{
  "name": "Bedroom Light",
  "command": "SetBrightness",
  "payload": 80,
  "acknowledge": true,
  "extraInfo": {}
}
```
