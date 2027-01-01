---
title: Kiekvienos sąsajos pranešimai
summary: Ką kiekvienai komandai turi msg.command ir msg.payload.
order: 1
source: 6
related: reference/state-messages, devices/types
---

Kiekviename mazgo **alexa-smart-home-v3** pranešime yra `msg.command` (komanda) ir `msg.payload` (jos reikšmė), vienodi Alexa ir Google, kai abi siunčia tą komandą. Jame taip pat yra `msg.name` (įrenginio pavadinimas), `msg.topic` (mazgo nustatymas Topic, tuščias, jei jo nenustatėte) ir `msg.acknowledge`.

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
| Scena | `Deactivate` | `"OFF"` | Abi |
| Įvestis | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Abi |
| Kanalas | `ChangeChannel` | `"101"` arba pavadinimas, pavyzdžiui, `"BBC 1"` | Abi |
| Kanalas | `SkipChannels` | per kiek kanalų pereiti, pavyzdžiui, 1 arba -1 | Abi |
| Atkūrimas | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | tas pats kaip msg.command | Abi |
| Garsiakalbis | `SetVolume` | nuo 0 iki 100 | Abi |
| Garsiakalbis | `AdjustVolume` | pokytis, pavyzdžiui, 10 arba -10; iš Google – žingsnių skaičius | Abi |
| Garsiakalbis (paprastas) | `AdjustVolume` | žingsnių skaičius, pavyzdžiui, 10 arba -10 | Alexa |
| Garsiakalbis | `SetMute` | `"ON"`, `"OFF"` | Abi |
| Garsiakalbis (paprastas) | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Termostato temperatūros iš abiejų atkeliauja paties įrenginio skale, o komandose taip pat yra `msg.temperatureScale`: `CELSIUS` arba `FAHRENHEIT`. Kitos skalės užklausa pirmiausia konvertuojama. Farenheito skalės termostatui, naudojamam su Google, teisingai žymai reikia Node-RED mazgų versijos 0.6.0.

- `ON` ateina tik iš Google. Ja prašoma, kad termostatas grįžtų į režimą, kurį turėjo prieš išjungiant. Būsenos mazgas nepriima `ON` kaip būsenos: grąžinkite šildymą į paskutinį režimą ir praneškite tą režimą, pavyzdžiui, `HEAT`. Žr. [termostatai](/help/recipes/thermostats#on).
- Iš Google Atkūrimas ateina kaip `Play`, `Pause`, `Stop`, `Next` ir `Previous`.
- Google kanalus keičia pagal numerį. Alexa pateikia ir kanalo pavadinimą.
- Mazgai perduoda `Deactivate`, kai jį siunčia Alexa arba Google. Ši paslauga scenas nustato kaip tokias, kurių negalima išjungti, todėl ši komanda paprastai neateina.
- Google užklausa grįžti į paskutinį kanalą (`returnChannel`) nepalaikoma: į ją atsakoma kaip į nepavykusią.
- Į komandą, kurios mazgai nepalaiko, iš karto atsakoma kaip į nepavykusią, o mazgas rodo įspėjimą, kuriame ji įvardyta.

Pavyzdys frazei „Alexa, set Bedroom Light to 80%“:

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
