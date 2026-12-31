---
title: "Sensorer: temperatur, rörelse och kontakt"
summary: Skicka sensorvärden till Alexa, för att fråga efter dem eller starta rutiner i Alexa.
order: 6
source: 2
related: state/report-state, reference/state-messages
---

**Enhetstyper:** Temperatursensor, Rörelsesensor, Kontaktsensor, var och en med gränssnittet med samma namn. Slå på **Rapportera status** för var och en. Google får inte de här sensorerna.

Sensorer tar inte emot kommandon: ditt flöde skickar deras värden till en statusnod.

## Det du kan säga {#say}

```say
"Alexa, what is the temperature in the lounge?"
"Alexa, is Back Door open?"
```

En rörelse- eller kontaktsensor kan också starta en rutin i Alexa: skapa en rutin i Alexa-appen och välj sensorn under **Smart Home** när du anger vad som startar den.

## Flödet {#flow}

Tre rader, en per sensor. Varje rad lyssnar på ett Tasmota-topic och skickar värdet till sensorns statusnod. Välj en annan enhet i varje statusnod.

```flow sensors
```

## Det du skickar {#state}

| Sensor | Status att skicka |
|---|---|
| Temperatur | `{ "temperature": 21.5 }` i enhetens skala |
| Rörelse | `{ "motion": "DETECTED" }` eller `"NOT_DETECTED"` |
| Kontakt | `{ "contact": "DETECTED" }` (öppen) eller `"NOT_DETECTED"` (stängd) |

Amazon kräver minst 30 sekunder mellan en rörelsesensors `DETECTED` och dess `NOT_DETECTED` (se [Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html)). Många sensorer väntar så länge av sig själva. Om din återställs tidigare, håll tillbaka `NOT_DETECTED` i ditt flöde, till exempel med en trigger-nod.

För de flesta automatiseringar är Node-RED självt snabbare och pålitligare än en rutin i Alexa: använd Alexa när du vill att den ska säga något eller styra enheter som bara Alexa känner till.
