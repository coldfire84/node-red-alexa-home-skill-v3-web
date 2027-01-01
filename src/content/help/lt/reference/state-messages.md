---
title: Būsenos pranešimai
summary: Būsenų pavadinimai ir reikšmės, kurias priima būsenos mazgas, ir kurios sąsajos rodo būseną.
order: 2
source: 4
related: state/report-state, troubleshoot/wrong-state
---

Būseną mazgui **alexa-smart-home-v3-state** siųskite kaip `msg.payload.state` su vienu ar keliais iš šių pavadinimų:

| Pavadinimas | Reikšmė |
|---|---|
| `power` | `"ON"` arba `"OFF"` |
| `brightness` | sveikasis skaičius nuo 0 iki 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | nuo 0 iki 360, nuo 0 iki 1, nuo 0 iki 1 (siųskite visus tris) |
| `colorTemperature` | kelvinai, sveikasis skaičius nuo 1000 iki 10000 |
| `percentage`, `percentageDelta` | sveikasis skaičius nuo 0 iki 100, pokytis nuo -100 iki 100 |
| `rangeValue`, `rangeValueDelta` | skaičius |
| `temperature` | skaičius įrenginio skale |
| `humidity` | skaičius nuo 0 iki 100, santykinė drėgmė (įrenginiai su sąsaja Drėgmė) |
| `thermostatSetPoint`, `targetSetpointDelta` | nuo -100 iki 100, skaičius |
| `thermostatMode` | `AUTO`, `COOL`, `ECO`, `EM_HEAT`, `HEAT` arba `OFF`, vienas iš įrenginio režimų |
| `lock` | `"LOCKED"` arba `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` arba `"NOT_DETECTED"` |
| `input` | įvestis, pavyzdžiui, `HDMI1` |
| `volume`, `volumeDelta`, `mute` | sveikasis skaičius nuo 0 iki 100, pokytis nuo -100 iki 100, `"ON"` arba `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } } }
```

Jūsų srauto sudarytam pranešimui be `msg.command` nereikia `msg.acknowledge`: būsenos mazgas jį laiko patvirtintu. Būsenos mazgas naudoja tik `msg.payload`, o kai pranešimas ateina iš komandų mazgo, dar `msg.command` ir `msg.acknowledge`. `msg.topic` jis nepaiso.

Būsenos mazgas patikrina kiekvieną reikšmę prieš ją siųsdamas. Šių taisyklių neatitinkanti reikšmė nesiunčiama, o mazgas įspėja, ką pataisyti, pavyzdžiui, `brightness must be a whole number from 0 to 100; got 500`. Pavadinimas, kurio nėra sąraše, taip pat nesiunčiamas. `thermostatMode` `ON` atmetamas: vietoj jo praneškite režimą, kuriuo termostatas veikia.

Pavadinimai, kurie baigiasi Delta, keičia išsaugotą reikšmę, todėl paslaugai pirmiausia reikia reikšmės.

`percentage` yra sąsaja Procentai, pavyzdžiui, ventiliatoriaus greitis. Tai ne drėgmė: jai siųskite `humidity`. Naudojant `humidity` reikia Node-RED mazgų versijos 0.6.0.

## Kurios sąsajos rodo būseną {#support}

| Sąsaja | Alexa programėlė | Google Home |
|---|---|---|
| Maitinimas, Ryškumas, Spalva, Spalvos temperatūra, Užraktas, Diapazonas, Termostatas, Kontaktinis jutiklis | Taip | Taip |
| Procentai, Judesio jutiklis, Temperatūros jutiklis | Taip | Ne |
| Drėgmės jutiklis | Taip | Tik termostatai |
| Įvestis, Garsiakalbis | Ne | Taip |
| Kanalas, Atkūrimas, Scena, Garsiakalbis (paprastas) | Ne | Ne |

Diapazono būsena Google pasiekia tik žaliuzių, ventiliatorių ir termostatų atveju. Termostatui Google taip pat rodo kambario temperatūrą, jei siunčiate `temperature`, ir drėgmę, jei siunčiate ir `humidity`.
