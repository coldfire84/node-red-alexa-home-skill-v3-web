---
title: "Termostati: temperatūra un režīms"
summary: Iestatiet mērķa temperatūru un režīmu un rādiet telpas temperatūru.
order: 4
source: 4
related: devices/types, state/report-state, reference/state-messages
---

**Ierīces veids:** Termostats/ HVAC. **Saskarne:** Termostats. Jaunai ierīcei kopā ar to tiek atzīmēts Temperatūras sensors, lai ziņotu telpas temperatūru; noņemiet atzīmi, ja jūsu termostatam nav sensora. Pievienojiet Mitrums, lai ziņotu arī mitrumu; Google rāda abus. Izvēlieties režīmus, kas ir jūsu apkurei; Apsilde vai Dzesēšana ir obligāts. Ieslēdziet **Ziņot stāvokli**. Termostatam ir viena mērķa temperatūra: termostati ar atsevišķām apsildes un dzesēšanas mērķa temperatūrām netiek atbalstīti.

Google rāda mitrumu tikai tad, kamēr termostats ziņo savu režīmu, mērķa temperatūru un telpas temperatūru.

```warning
Fārenheita termostatam, ko izmanto ar Google, vajadzīga Node-RED mezglu versija 0.6.0, kas Google komandas apzīmē ar ierīces skalu.
```

## Ko varat teikt {#say}

```say
"Alexa, set [[device|Hall Thermostat]] to 21 degrees"
"Alexa, raise the temperature on [[device|Hall Thermostat]]"
"Hey Google, set [[device|Hall Thermostat]] to heat"
```

## Plūsma {#flow}

Funkcija atceras mērķa temperatūru un režīmu, ziņo tos kā stāvokli un nodod tos debug mezglam: aizstājiet to ar savas apkures mezgliem. Apakšējā rinda ziņo telpas temperatūru no Tasmota sensora.

```flow thermostats
```

## Importējiet {#import}

1. Izvēlieties **Kopēt plūsmu**, pēc tam Node-RED atveriet galveno izvēlni un izvēlieties **Import**. Ielīmējiet un izvēlieties **Import**.
2. Veiciet dubultklikšķi uz katra mezgla **alexa-smart-home-v3** (un tā stāvokļa mezgla), izvēlieties savu kontu un ierīci, pēc tam izvēlieties **Done**.
3. Mezglā **tele/hall-sensor/SENSOR** izvēlieties savu MQTT brokeri un nomainiet tēmu uz sava sensora tēmu.
4. Izvēlieties **Deploy**. Zem ierīces mezgla redzams **connected**.

## Kas nonāk jūsu plūsmā {#messages}

| Jūs sakāt | msg.command | msg.payload |
|---|---|---|
| "set to 21 degrees" | `SetTargetTemperature` | `21` |
| "raise the temperature" (tikai Alexa) | `AdjustTargetTemperature` | `1` vai `-1` |
| "set to heat" | `SetThermostatMode` | `HEAT`, `COOL`, `AUTO`, `ECO`, `OFF` vai `ON` (tikai Google) |

Temperatūras no Alexa un Google pienāk pašas ierīces skalā, un `msg.temperatureScale` ir iestatīts uz `CELSIUS` vai `FAHRENHEIT`. Pakalpojums pārrēķina pieprasījumu otrā skalā, noapaļojot līdz tuvākajai Celsija grāda pusei vai veselam Fārenheita grādam. Temperatūra ārpus ierīcei iestatītā diapazona tiek noraidīta, pirms tā nonāk jūsu plūsmā. Arī izmaiņa tiek pārbaudīta, tiklīdz pakalpojums zina mērķa temperatūru, tāpēc ziņojiet to no savas plūsmas.

## Režīms Ieslēgts {#on}

Ieslēgts ir Google režīms. Kad Google termostatu ieslēdz, jūsu plūsma saņem `SetThermostatMode` ar `ON`. Ar to Google domā "atgriezties režīmā, kas bija pirms izslēgšanas". Stāvokļa mezgls nepieņem `ON` kā `thermostatMode`, tāpēc neziņojiet to. Pārslēdziet apkuri atpakaļ uz tās pēdējo režīmu un ziņojiet šo režīmu, piemēram, `HEAT`. Iepriekš redzamā plūsma to dara.
