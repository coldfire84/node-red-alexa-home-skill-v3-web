---
title: Stāvokļa ziņojumi
summary: Stāvokļu nosaukumi un vērtības, ko pieņem stāvokļa mezgls, un kuras saskarnes rāda stāvokli.
order: 2
source: 1
related: state/report-state, troubleshoot/wrong-state
---

Sūtiet stāvokli mezglam **alexa-smart-home-v3-state** kā `msg.payload.state` ar vienu vai vairākiem no šiem nosaukumiem:

| Nosaukums | Vērtība |
|---|---|
| `power` | `"ON"` vai `"OFF"` |
| `brightness` | no 0 līdz 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | no 0 līdz 360, no 0 līdz 1, no 0 līdz 1 (sūtiet visus trīs) |
| `colorTemperature` | kelvini |
| `percentage`, `percentageDelta` | no 0 līdz 100, no -100 līdz 100 |
| `rangeValue`, `rangeValueDelta` | skaitlis |
| `temperature` | skaitlis ierīces skalā |
| `thermostatSetPoint`, `targetSetpointDelta` | skaitlis |
| `thermostatMode` | viens no ierīces režīmiem ar lielajiem burtiem: `HEAT` |
| `lock` | `"LOCKED"` vai `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` vai `"NOT_DETECTED"` |
| `input` | ievade, piemēram, `HDMI1` |
| `volume`, `volumeDelta`, `mute` | skaitlis, izmaiņa, `"ON"` vai `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } }, "acknowledge": true }
```

Nosaukumi, kas beidzas ar Delta, maina saglabāto vērtību, tāpēc pakalpojumam vispirms vajadzīga vērtība.

## Kuras saskarnes rāda stāvokli {#support}

| Saskarne | Alexa lietotne | Google Home |
|---|---|---|
| Barošana, Spilgtums, Krāsa, Krāsu temperatūra, Slēdzene, Diapazons, Termostats | Jā | Jā |
| Procenti, Kontakta sensors, Kustības sensors, Temperatūras sensors | Jā | Nē |
| Ievade, Skaļrunis | Nē | Jā |
| Kanāls, Atskaņošana, Aina, Skaļrunis (vienkāršs) | Nē | Nē |

Diapazona stāvoklis Google sasniedz tikai žalūzijām, ventilatoriem un termostatiem. Termostatam Google rāda arī telpas temperatūru, ja sūtāt `temperature`.
