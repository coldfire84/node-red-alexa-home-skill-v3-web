---
title: Katras saskarnes ziņojumi
summary: Ko katrai komandai satur msg.command un msg.payload.
order: 1
source: 2
related: reference/state-messages, devices/types
---

Katrā mezgla **alexa-smart-home-v3** ziņojumā ir `msg.command` (komanda) un `msg.payload` (tās vērtība), vienādi Alexa un Google visur, kur abi sūta šo komandu. Tajā ir arī `msg.name` (ierīces nosaukums) un `msg.acknowledge`.

Alexa ziņojumos ir arī `msg.extraInfo`, kas parasti ir tukšs. Google ziņojumos ir `msg.params`, kurā ir Google pašas parametri. Ja sūtāt ziņojumu atbildes mezglam, saglabājiet `msg._messageId`, `msg._endpointId` un `msg._confId`.

| Saskarne | msg.command | msg.payload | No kā |
|---|---|---|---|
| Barošana | `TurnOn`, `TurnOff` | `"ON"`, `"OFF"` | Abi |
| Spilgtums | `SetBrightness` | no 0 līdz 100 | Abi |
| Spilgtums | `AdjustBrightness` | no -100 līdz 100 | Alexa |
| Krāsa | `SetColor` | `{ hue: 0-360, saturation: 0-1, brightness: 0-1 }` | Abi |
| Krāsu temperatūra | `SetColorTemperature` | kelvini, piemēram, 2700 | Abi |
| Krāsu temperatūra | `IncreaseColorTemperature`, `DecreaseColorTemperature` | tas pats, kas msg.command | Alexa |
| Procenti | `SetPercentage`, `AdjustPercentage` | no 0 līdz 100, no -100 līdz 100 | Alexa |
| Diapazons | `SetRangeValue` | no 0 līdz 100 (žalūzijas), no 0 līdz 10 (citas); Google ventilatori no `"S1"` līdz `"S10"` | Abi |
| Diapazons | `AdjustRangeValue` | izmaiņa, piemēram, -10 | Alexa |
| Termostats | `SetTargetTemperature` | temperatūra | Abi |
| Termostats | `AdjustTargetTemperature` | izmaiņa, piemēram, 1 vai -1 | Alexa |
| Termostats | `SetThermostatMode` | `AUTO`, `COOL`, `HEAT`, `ECO`, `OFF`, `ON` (Google) | Abi |
| Slēdzene | `Lock`, `Unlock` | tas pats, kas msg.command | Abi |
| Aina | `Activate` | `"ON"` | Abi |
| Ievade | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Alexa |
| Kanāls | `ChangeChannel` | `"101"` vai nosaukums, piemēram, `"BBC 1"` | Alexa |
| Atskaņošana | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | tas pats, kas msg.command | Alexa |
| Skaļrunis | `SetVolume` | no 0 līdz 100 | Abi |
| Skaļrunis, Skaļrunis (vienkāršs) | `AdjustVolume` | izmaiņa; Skaļrunis (vienkāršs) soļos | Alexa |
| Skaļrunis | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Alexa termostata komandās ir arī `msg.temperatureScale` (`CELSIUS` vai `FAHRENHEIT`). Google termostata komandas vienmēr ir Celsija grādos.

Piemērs frāzei "Alexa, set Bedroom Light to 80%":

```json
{
  "name": "Bedroom Light",
  "command": "SetBrightness",
  "payload": 80,
  "acknowledge": true,
  "extraInfo": {}
}
```
