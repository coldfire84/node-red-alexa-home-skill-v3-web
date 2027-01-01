---
title: "Sensorer: temperatur, luftfuktighet, rörelse och kontakt"
summary: Skicka sensorvärden till Alexa och Google, för att fråga efter dem eller starta rutiner i Alexa.
order: 6
source: 4
related: state/report-state, reference/state-messages
---

**Enhetstyper:** Temperatur-/fuktsensor, Rörelsesensor, Kontaktsensor, var och en med gränssnittet med samma namn. Lägg till gränssnittet **Luftfuktighet** på en temperatursensor som också mäter luftfuktighet. Slå på **Rapportera status** för var och en.

Sensorer tar inte emot kommandon: ditt flöde skickar deras värden till en statusnod.

## Det du kan säga {#say}

```say
"Alexa, what is the temperature in the lounge?"
"Alexa, is Back Door open?"
```

Amazon har inget röstkommando för luftfuktighet: Alexa får värdet, och Alexa-appen visar det med enheten.

En rörelse- eller kontaktsensor kan också starta en rutin i Alexa: skapa en rutin i Alexa-appen och välj sensorn under **Smart Home** när du anger vad som startar den.

## I Google Home {#google}

Google visar temperatur-, fukt-, rörelse- och kontaktsensorer i Google Home-appen, med deras värden. En rörelsesensor visas som upptagen eller inte upptagen.

```say
"Hey Google, vad är temperaturen i vardagsrummet?"
```

En ny sensor visar ett värde först när ditt flöde har skickat ett. Tills dess visar Google den som inte redo.

## Flödet {#flow}

Tre rader, en per sensor. Varje rad lyssnar på ett Tasmota-topic och skickar värdet till sensorns statusnod. Välj en annan enhet i varje statusnod. Den första raden skickar även luftfuktigheten när sensorn mäter den.

```flow sensors
```

## Det du skickar {#state}

| Sensor | Status att skicka |
|---|---|
| Temperatur | `{ "temperature": 21.5 }` i enhetens skala |
| Luftfuktighet | `{ "humidity": 48 }`, den relativa luftfuktigheten från 0 till 100 (kräver Node-RED-noderna 0.6.0) |
| Rörelse | `{ "motion": "DETECTED" }` eller `"NOT_DETECTED"` |
| Kontakt | `{ "contact": "DETECTED" }` (öppen) eller `"NOT_DETECTED"` (stängd) |

Amazon kräver minst 30 sekunder mellan en rörelsesensors `DETECTED` och dess `NOT_DETECTED` (se [Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html)). Många sensorer väntar så länge av sig själva. Om din återställs tidigare, håll tillbaka `NOT_DETECTED` i ditt flöde, till exempel med en trigger-nod.

För de flesta automatiseringar är Node-RED självt snabbare och pålitligare än en rutin i Alexa: använd Alexa när du vill att den ska säga något eller styra enheter som bara Alexa känner till.
