---
title: "Termostati: temperatūra un režīms"
summary: Iestatiet mērķa temperatūru un režīmu un rādiet telpas temperatūru.
order: 4
source: 2
related: devices/types, state/report-state, reference/state-messages
---

**Ierīces veids:** Termostats/ HVAC. **Saskarne:** Termostats (pievienojiet Temperatūras sensors, lai ziņotu telpas temperatūru). Izvēlieties režīmus, kas ir jūsu apkurei; Apsilde vai Dzesēšana ir obligāts. Ieslēdziet **Ziņot stāvokli**. Termostatam ir viena mērķa temperatūra: termostati ar atsevišķām apsildes un dzesēšanas mērķa temperatūrām netiek atbalstīti.

```warning
Google vienmēr izmanto Celsija grādus neatkarīgi no ierīcei iestatītās skalas. Termostatam, ko vadāt ar Google, izmantojiet Celsija skalu.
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

Temperatūras komandās ir arī `msg.temperatureScale`: no Alexa `CELSIUS` vai `FAHRENHEIT`, no Google vienmēr `CELSIUS`. Temperatūra ārpus ierīcei iestatītā diapazona tiek noraidīta, pirms tā nonāk jūsu plūsmā; relatīvas izmaiņas netiek pārbaudītas, tāpēc funkcijā ievērojiet savas apkures robežas.

## Režīms Ieslēgts {#on}

Ieslēgts ir Google režīms. Kad Google termostatu ieslēdz, jūsu plūsma saņem `SetThermostatMode` ar `ON`. Ar to Google domā "atgriezties režīmā, kas bija pirms izslēgšanas". Stāvokļa mezgls nepieņem `ON` kā `thermostatMode`, tāpēc neziņojiet to. Pārslēdziet apkuri atpakaļ uz tās pēdējo režīmu un ziņojiet šo režīmu, piemēram, `HEAT`. Iepriekš redzamā plūsma to dara.
