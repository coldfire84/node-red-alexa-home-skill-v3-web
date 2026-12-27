---
title: Būsenos pranešimai
summary: Būsenų pavadinimai ir reikšmės, kurias priima būsenos mazgas, ir kurios sąsajos rodo būseną.
order: 2
source: 1
related: state/report-state, troubleshoot/wrong-state
---

Būseną mazgui **alexa-smart-home-v3-state** siųskite kaip `msg.payload.state` su vienu ar keliais iš šių pavadinimų:

| Pavadinimas | Reikšmė |
|---|---|
| `power` | `"ON"` arba `"OFF"` |
| `brightness` | nuo 0 iki 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | nuo 0 iki 360, nuo 0 iki 1, nuo 0 iki 1 (siųskite visus tris) |
| `colorTemperature` | kelvinai |
| `percentage`, `percentageDelta` | nuo 0 iki 100, nuo -100 iki 100 |
| `rangeValue`, `rangeValueDelta` | skaičius |
| `temperature` | skaičius įrenginio skale |
| `thermostatSetPoint`, `targetSetpointDelta` | skaičius |
| `thermostatMode` | vienas iš įrenginio režimų didžiosiomis raidėmis: `HEAT` |
| `lock` | `"LOCKED"` arba `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` arba `"NOT_DETECTED"` |
| `input` | įvestis, pavyzdžiui, `HDMI1` |
| `volume`, `volumeDelta`, `mute` | skaičius, pokytis, `"ON"` arba `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } }, "acknowledge": true }
```

Pavadinimai, kurie baigiasi Delta, keičia išsaugotą reikšmę, todėl paslaugai pirmiausia reikia reikšmės.

## Kurios sąsajos rodo būseną {#support}

| Sąsaja | Alexa programėlė | Google Home |
|---|---|---|
| Maitinimas, Ryškumas, Spalva, Spalvos temperatūra, Užraktas, Diapazonas, Termostatas | Taip | Taip |
| Procentai, Kontaktinis jutiklis, Judesio jutiklis, Temperatūros jutiklis | Taip | Ne |
| Įvestis, Garsiakalbis | Ne | Taip |
| Kanalas, Atkūrimas, Scena, Garsiakalbis (paprastas) | Ne | Ne |

Diapazono būsena Google pasiekia tik žaliuzių, ventiliatorių ir termostatų atveju. Termostatui Google taip pat rodo kambario temperatūrą, jei siunčiate `temperature`.
