---
title: "Sensorer: temperatur, luftfugtighed, bevægelse og kontakt"
summary: Send sensormålinger til Alexa og Google, så du kan spørge efter dem eller starte rutiner i Alexa.
order: 6
source: 4
related: state/report-state, reference/state-messages
---

**Enhedstyper:** Temperatur-/fugtighedssensor, Bevægelsessensor, Kontaktsensor, hver med grænsefladen af samme navn. Tilføj grænsefladen **Luftfugtighed** til en temperatursensor, der også måler luftfugtighed. Slå **Rapportér status** til for hver af dem.

Sensorer modtager ingen kommandoer: dit flow sender deres målinger til en status-node.

## Det kan du sige {#say}

```say
"Alexa, what is the temperature in the lounge?"
"Alexa, is Back Door open?"
```

Amazon har ingen stemmekommando til luftfugtighed på sin liste: Alexa får målingen, og Alexa-appen viser den sammen med enheden.

En bevægelses- eller kontaktsensor kan også starte en rutine i Alexa: opret en rutine i Alexa-appen, og vælg sensoren under **Smart Home**, når du angiver, hvad der starter den.

## I Google Home {#google}

Google viser temperatur-, fugtigheds-, bevægelses- og kontaktsensorer i Google Home-appen med deres målinger. En bevægelsessensor vises som optaget eller ikke optaget.

```say
"Hey Google, hvad er temperaturen i stuen?"
```

En ny sensor viser først en måling, når dit flow har sendt en. Indtil da viser Google den som ikke klar.

## Flowet {#flow}

Tre rækker, én pr. sensor. Hver række lytter på et Tasmota-topic og sender målingen til sensorens status-node. Vælg en anden enhed i hver status-node. Den første række sender også luftfugtigheden, når sensoren måler den.

```flow sensors
```

## Det skal du sende {#state}

| Sensor | Status, der skal sendes |
|---|---|
| Temperatur | `{ "temperature": 21.5 }` i enhedens skala |
| Luftfugtighed | `{ "humidity": 48 }`, den relative luftfugtighed fra 0 til 100 (kræver Node-RED-noderne 0.6.0) |
| Bevægelse | `{ "motion": "DETECTED" }` eller `"NOT_DETECTED"` |
| Kontakt | `{ "contact": "DETECTED" }` (åben) eller `"NOT_DETECTED"` (lukket) |

Amazon kræver mindst 30 sekunder mellem en bevægelsessensors `DETECTED` og dens `NOT_DETECTED` (se [Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html)). Mange sensorer venter selv så længe. Hvis din melder fri før, så hold `NOT_DETECTED` tilbage i dit flow, for eksempel med en trigger-node.

Til de fleste automatiseringer er Node-RED selv hurtigere og mere pålidelig end en rutine i Alexa: brug Alexa, når du vil have den til at sige noget eller styre enheder, som kun Alexa kender.
