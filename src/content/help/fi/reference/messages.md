---
title: Viestit rajapinnoittain
summary: Mitä msg.command ja msg.payload sisältävät kunkin komennon kohdalla.
order: 1
source: 1
related: reference/state-messages, devices/types
---

Jokaisessa **alexa-smart-home-v3**-solmun viestissä on `msg.command` (komento) ja `msg.payload` (sen arvo), samat Alexalle ja Googlelle aina, kun molemmat lähettävät komennon. Siinä on myös `msg.name` (laitteen nimi) ja `msg.acknowledge`.

Alexan viesteissä on lisäksi `msg.extraInfo`, joka on yleensä tyhjä. Googlen viesteissä on `msg.params`, joka sisältää Googlen omat parametrit. Säilytä `msg._messageId`, `msg._endpointId` ja `msg._confId`, jos lähetät viestin vastaussolmulle.

| Rajapinta | msg.command | msg.payload | Lähettäjä |
|---|---|---|---|
| Virta | `TurnOn`, `TurnOff` | `"ON"`, `"OFF"` | Molemmat |
| Kirkkaus | `SetBrightness` | 0–100 | Molemmat |
| Kirkkaus | `AdjustBrightness` | -100…100 | Alexa |
| Väri | `SetColor` | `{ hue: 0-360, saturation: 0-1, brightness: 0-1 }` | Molemmat |
| Värilämpötila | `SetColorTemperature` | kelvineinä, esimerkiksi 2700 | Molemmat |
| Värilämpötila | `IncreaseColorTemperature`, `DecreaseColorTemperature` | sama kuin msg.command | Alexa |
| Prosentti | `SetPercentage`, `AdjustPercentage` | 0–100, -100…100 | Alexa |
| Asteikko | `SetRangeValue` | 0–100 (kaihtimet), 0–10 (muut); Googlen tuulettimet `"S1"`–`"S10"` | Molemmat |
| Asteikko | `AdjustRangeValue` | muutos, esimerkiksi -10 | Alexa |
| Termostaatti | `SetTargetTemperature` | lämpötila | Molemmat |
| Termostaatti | `AdjustTargetTemperature` | muutos, esimerkiksi 1 tai -1 | Alexa |
| Termostaatti | `SetThermostatMode` | `AUTO`, `COOL`, `HEAT`, `ECO`, `OFF`, `ON` (Google) | Molemmat |
| Lukko | `Lock`, `Unlock` | sama kuin msg.command | Molemmat |
| Tilanne | `Activate` | `"ON"` | Molemmat |
| Tulolähde | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Alexa |
| Kanava | `ChangeChannel` | `"101"` tai nimi, esimerkiksi `"BBC 1"` | Alexa |
| Toisto | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | sama kuin msg.command | Alexa |
| Kaiutin | `SetVolume` | 0–100 | Molemmat |
| Kaiutin, Kaiutin (perus) | `AdjustVolume` | muutos; Kaiutin (perus) -rajapinnalla askelina | Alexa |
| Kaiutin | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Alexan termostaattikomennoissa on myös `msg.temperatureScale` (`CELSIUS` tai `FAHRENHEIT`). Googlen termostaattikomennot ovat aina celsiusasteina.

Esimerkki lauseesta "Alexa, set Bedroom Light to 80%":

```json
{
  "name": "Bedroom Light",
  "command": "SetBrightness",
  "payload": 80,
  "acknowledge": true,
  "extraInfo": {}
}
```
