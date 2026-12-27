---
title: Tilaviestit
summary: Tilasolmun hyväksymät tilojen nimet ja arvot sekä rajapinnat, jotka näyttävät tilan.
order: 2
source: 1
related: state/report-state, troubleshoot/wrong-state
---

Lähetä tila **alexa-smart-home-v3-state**-solmulle muodossa `msg.payload.state`, jossa on yksi tai useampi seuraavista nimistä:

| Nimi | Arvo |
|---|---|
| `power` | `"ON"` tai `"OFF"` |
| `brightness` | 0–100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | 0–360, 0–1, 0–1 (lähetä kaikki kolme) |
| `colorTemperature` | kelvineinä |
| `percentage`, `percentageDelta` | 0–100, -100…100 |
| `rangeValue`, `rangeValueDelta` | luku |
| `temperature` | luku laitteen asteikolla |
| `thermostatSetPoint`, `targetSetpointDelta` | luku |
| `thermostatMode` | jokin laitteen tiloista isoin kirjaimin: `HEAT` |
| `lock` | `"LOCKED"` tai `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` tai `"NOT_DETECTED"` |
| `input` | tulolähde, esimerkiksi `HDMI1` |
| `volume`, `volumeDelta`, `mute` | luku, muutos, `"ON"` tai `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } }, "acknowledge": true }
```

Delta-päätteiset nimet muuttavat tallennettua arvoa, joten palvelu tarvitsee ensin arvon.

## Rajapinnat, jotka näyttävät tilan {#support}

| Rajapinta | Alexa-sovellus | Google Home |
|---|---|---|
| Virta, Kirkkaus, Väri, Värilämpötila, Lukko, Asteikko, Termostaatti | Kyllä | Kyllä |
| Prosentti, Ovi-/ikkuna-anturi, Liiketunnistin, Lämpötila-anturi | Kyllä | Ei |
| Tulolähde, Kaiutin | Ei | Kyllä |
| Kanava, Toisto, Tilanne, Kaiutin (perus) | Ei | Ei |

Asteikon tila välittyy Googlelle vain kaihtimille, tuulettimille ja termostaateille. Termostaatille Google näyttää myös huoneen lämpötilan, jos lähetät arvon `temperature`.
