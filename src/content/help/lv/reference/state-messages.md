---
title: Stāvokļa ziņojumi
summary: Stāvokļu nosaukumi un vērtības, ko pieņem stāvokļa mezgls, un kuras saskarnes rāda stāvokli.
order: 2
source: 4
related: state/report-state, troubleshoot/wrong-state
---

Sūtiet stāvokli mezglam **alexa-smart-home-v3-state** kā `msg.payload.state` ar vienu vai vairākiem no šiem nosaukumiem:

| Nosaukums | Vērtība |
|---|---|
| `power` | `"ON"` vai `"OFF"` |
| `brightness` | vesels skaitlis no 0 līdz 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | no 0 līdz 360, no 0 līdz 1, no 0 līdz 1 (sūtiet visus trīs) |
| `colorTemperature` | kelvini, vesels skaitlis no 1000 līdz 10000 |
| `percentage`, `percentageDelta` | vesels skaitlis no 0 līdz 100, izmaiņa no -100 līdz 100 |
| `rangeValue`, `rangeValueDelta` | skaitlis |
| `temperature` | skaitlis ierīces skalā |
| `humidity` | skaitlis no 0 līdz 100, relatīvais mitrums (ierīces ar saskarni Mitrums) |
| `thermostatSetPoint`, `targetSetpointDelta` | no -100 līdz 100, skaitlis |
| `thermostatMode` | `AUTO`, `COOL`, `ECO`, `EM_HEAT`, `HEAT` vai `OFF`, viens no ierīces režīmiem |
| `lock` | `"LOCKED"` vai `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` vai `"NOT_DETECTED"` |
| `input` | ievade, piemēram, `HDMI1` |
| `volume`, `volumeDelta`, `mute` | vesels skaitlis no 0 līdz 100, izmaiņa no -100 līdz 100, `"ON"` vai `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } } }
```

Jūsu plūsmas veidotam ziņojumam bez `msg.command` nav vajadzīgs `msg.acknowledge`: stāvokļa mezgls to uzskata par apstiprinātu. Stāvokļa mezgls izmanto tikai `msg.payload`, kā arī `msg.command` un `msg.acknowledge`, ja ziņojums nāk no komandu mezgla. `msg.topic` tas ignorē.

Stāvokļa mezgls pārbauda katru vērtību, pirms to sūta. Vērtība, kas neatbilst šiem noteikumiem, netiek sūtīta, un mezgls brīdina, norādot, kas jālabo, piemēram, `brightness must be a whole number from 0 to 100; got 500`. Arī nosaukums, kura nav sarakstā, netiek sūtīts. `thermostatMode` `ON` tiek noraidīts: tā vietā ziņojiet režīmu, kurā termostats ir.

Nosaukumi, kas beidzas ar Delta, maina saglabāto vērtību, tāpēc pakalpojumam vispirms vajadzīga vērtība.

`percentage` ir saskarne Procenti, piemēram, ventilatora ātrums. Tas nav mitrums: tam sūtiet `humidity`. `humidity` vajadzīga Node-RED mezglu versija 0.6.0.

## Kuras saskarnes rāda stāvokli {#support}

| Saskarne | Alexa lietotne | Google Home |
|---|---|---|
| Barošana, Spilgtums, Krāsa, Krāsu temperatūra, Slēdzene, Diapazons, Termostats, Kontakta sensors | Jā | Jā |
| Procenti, Kustības sensors, Temperatūras sensors | Jā | Nē |
| Mitruma sensors | Jā | Tikai termostatiem |
| Ievade, Skaļrunis | Nē | Jā |
| Kanāls, Atskaņošana, Aina, Skaļrunis (vienkāršs) | Nē | Nē |

Diapazona stāvoklis Google sasniedz tikai žalūzijām, ventilatoriem un termostatiem. Termostatam Google rāda arī telpas temperatūru, ja sūtāt `temperature`, un mitrumu, ja sūtāt arī `humidity`.
