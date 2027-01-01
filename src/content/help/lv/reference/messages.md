---
title: Katras saskarnes ziņojumi
summary: Ko katrai komandai satur msg.command un msg.payload.
order: 1
source: 6
related: reference/state-messages, devices/types
---

Katrā mezgla **alexa-smart-home-v3** ziņojumā ir `msg.command` (komanda) un `msg.payload` (tās vērtība), vienādi Alexa un Google visur, kur abi sūta šo komandu. Tajā ir arī `msg.name` (ierīces nosaukums), `msg.topic` (mezgla iestatījums Topic, tukšs, ja to neiestatāt) un `msg.acknowledge`.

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
| Aina | `Deactivate` | `"OFF"` | Abi |
| Ievade | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Abi |
| Kanāls | `ChangeChannel` | `"101"` vai nosaukums, piemēram, `"BBC 1"` | Abi |
| Kanāls | `SkipChannels` | par cik kanāliem pārslēgties, piemēram, 1 vai -1 | Abi |
| Atskaņošana | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | tas pats, kas msg.command | Abi |
| Skaļrunis | `SetVolume` | no 0 līdz 100 | Abi |
| Skaļrunis | `AdjustVolume` | izmaiņa, piemēram, 10 vai -10; no Google soļu skaits | Abi |
| Skaļrunis (vienkāršs) | `AdjustVolume` | soļu skaits, piemēram, 10 vai -10 | Alexa |
| Skaļrunis | `SetMute` | `"ON"`, `"OFF"` | Abi |
| Skaļrunis (vienkāršs) | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Termostata temperatūras no abiem pienāk pašas ierīces skalā, un komandās ir arī `msg.temperatureScale`: `CELSIUS` vai `FAHRENHEIT`. Pieprasījums otrā skalā vispirms tiek pārrēķināts. Fārenheita termostatam, ko izmanto ar Google, pareizam apzīmējumam vajadzīga Node-RED mezglu versija 0.6.0.

- `ON` nāk tikai no Google. Tā lūdz termostatam atgriezties režīmā, kāds tam bija pirms izslēgšanas. Stāvokļa mezgls nepieņem `ON` kā stāvokli: pārslēdziet apkuri atpakaļ uz tās pēdējo režīmu un ziņojiet šo režīmu, piemēram, `HEAT`. Skatiet [termostati](/help/recipes/thermostats#on).
- No Google Atskaņošana pienāk kā `Play`, `Pause`, `Stop`, `Next` un `Previous`.
- Google pārslēdz kanālus pēc numura. Alexa sniedz arī kanāla nosaukumu.
- Mezgli nodod `Deactivate`, kad to sūta Alexa vai Google. Šis pakalpojums iestata ainas kā tādas, kuras nevar izslēgt, tāpēc tā parasti nepienāk.
- Google pieprasījums atgriezties iepriekšējā kanālā (`returnChannel`) netiek atbalstīts: uz to tiek atbildēts kā uz neizdevušos.
- Uz komandu, ko mezgli neatbalsta, uzreiz tiek atbildēts kā uz neizdevušos, un mezgls rāda brīdinājumu, kurā tā nosaukta.

Piemērs frāzei "Alexa, set Bedroom Light to 80%":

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
