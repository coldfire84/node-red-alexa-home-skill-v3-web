---
title: Viestit rajapinnoittain
summary: Mitä msg.command ja msg.payload sisältävät kunkin komennon kohdalla.
order: 1
source: 6
related: reference/state-messages, devices/types
---

Jokaisessa **alexa-smart-home-v3**-solmun viestissä on `msg.command` (komento) ja `msg.payload` (sen arvo), samat Alexalle ja Googlelle aina, kun molemmat lähettävät komennon. Siinä on myös `msg.name` (laitteen nimi), `msg.topic` (solmun Topic-asetus, tyhjä, ellet aseta sitä) ja `msg.acknowledge`.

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
| Tilanne | `Deactivate` | `"OFF"` | Molemmat |
| Tulolähde | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Molemmat |
| Kanava | `ChangeChannel` | `"101"` tai nimi, esimerkiksi `"BBC 1"` | Molemmat |
| Kanava | `SkipChannels` | montako kanavaa siirrytään, esimerkiksi 1 tai -1 | Molemmat |
| Toisto | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | sama kuin msg.command | Molemmat |
| Kaiutin | `SetVolume` | 0–100 | Molemmat |
| Kaiutin | `AdjustVolume` | muutos, esimerkiksi 10 tai -10; Googlelta askelten määrä | Molemmat |
| Kaiutin (perus) | `AdjustVolume` | askelten määrä, esimerkiksi 10 tai -10 | Alexa |
| Kaiutin | `SetMute` | `"ON"`, `"OFF"` | Molemmat |
| Kaiutin (perus) | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Termostaatin lämpötilat saapuvat laitteen omalla asteikolla kummaltakin, ja komennoissa on myös `msg.temperatureScale`: `CELSIUS` tai `FAHRENHEIT`. Toisella asteikolla tehty pyyntö muunnetaan ensin. Googlen kanssa käytettävä Fahrenheit-termostaatti vaatii Node-RED-solmujen version 0.6.0, jotta merkintä on oikea.

- `ON` tulee vain Googlelta. Se pyytää termostaattia palaamaan tilaan, joka sillä oli ennen sammuttamista. Tilasolmu ei hyväksy arvoa `ON` tilaksi: palauta lämmitys viimeisimpään tilaansa ja raportoi se tila, esimerkiksi `HEAT`. Katso [termostaatit](/help/recipes/thermostats#on).
- Googlelta Toisto saapuu komentoina `Play`, `Pause`, `Stop`, `Next` ja `Previous`.
- Google vaihtaa kanavia numerolla. Alexa antaa myös kanavan nimen.
- Solmut välittävät komennon `Deactivate`, kun Alexa tai Google lähettää sen. Tämä palvelu määrittää tilanteet sellaisiksi, joita ei voi sammuttaa, joten sitä ei yleensä tule.
- Googlen pyyntöä palata edelliselle kanavalle (`returnChannel`) ei tueta: siihen vastataan epäonnistuneeksi.
- Komento, jota solmut eivät tue, vastataan heti epäonnistuneeksi, ja solmu näyttää varoituksen, jossa komento mainitaan.

Esimerkki lauseesta "Alexa, set Bedroom Light to 80%":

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
