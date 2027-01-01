---
title: "Sensori: temperatūra, mitrums, kustība un kontakts"
summary: Sūtiet sensoru rādījumus uz Alexa, lai varētu tos pajautāt vai palaist Alexa rutīnas.
order: 6
source: 3
related: state/report-state, reference/state-messages
---

**Ierīču veidi:** Temperatūras/mitruma sensors, Kustības sensors, Kontakta sensors, katrs ar tāda paša nosaukuma saskarni. Temperatūras sensoram, kas nolasa arī mitrumu, pievienojiet saskarni **Mitrums**. Katram ieslēdziet **Ziņot stāvokli**. Google šos sensorus nesaņem.

Sensori nepieņem komandas: jūsu plūsma sūta to rādījumus stāvokļa mezglam.

## Ko varat teikt {#say}

```say
"Alexa, what is the temperature in the lounge?"
"Alexa, is Back Door open?"
```

Amazon nenorāda nevienu balss pieprasījumu mitrumam: Alexa saņem rādījumu, un Alexa lietotne to rāda kopā ar ierīci.

Kustības vai kontakta sensors var arī palaist Alexa rutīnu: Alexa lietotnē izveidojiet rutīnu un, iestatot, kas to palaiž, sadaļā **Smart Home** izvēlieties sensoru.

## Plūsma {#flow}

Trīs rindas, pa vienai katram sensoram. Katra klausās Tasmota tēmā un sūta rādījumu attiecīgā sensora stāvokļa mezglam. Katrā stāvokļa mezglā izvēlieties citu ierīci. Pirmā rinda sūta arī mitrumu, ja sensors to nolasa.

```flow sensors
```

## Ko sūtīt {#state}

| Sensors | Sūtāmais stāvoklis |
|---|---|
| Temperatūra | `{ "temperature": 21.5 }` ierīces skalā |
| Mitrums | `{ "humidity": 48 }`, relatīvais mitrums no 0 līdz 100 (vajadzīgi Node-RED mezgli 0.6.0) |
| Kustība | `{ "motion": "DETECTED" }` vai `"NOT_DETECTED"` |
| Kontakts | `{ "contact": "DETECTED" }` (atvērts) vai `"NOT_DETECTED"` (aizvērts) |

Amazon prasa vismaz 30 sekundes starp kustības sensora `DETECTED` un tā `NOT_DETECTED` (skatiet [Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html)). Daudzi sensori tik ilgi nogaida paši. Ja jūsējais atiestatās ātrāk, aizturiet `NOT_DETECTED` savā plūsmā, piemēram, ar mezglu trigger.

Lielākajai daļai automatizāciju pats Node-RED ir ātrāks un uzticamāks nekā Alexa rutīna: izmantojiet Alexa, ja vēlaties, lai tā runātu vai vadītu ierīces, ko zina tikai Alexa.
