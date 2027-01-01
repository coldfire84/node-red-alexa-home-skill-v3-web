---
title: "Sensorer: temperatur, luftfuktighet, bevegelse og kontakt"
summary: Send sensormålinger til Alexa og Google, for å spørre etter dem eller starte rutiner i Alexa.
order: 6
source: 4
related: state/report-state, reference/state-messages
---

**Enhetstyper:** Temperatur-/fuktighetssensor, Bevegelsessensor, Kontaktsensor, hver med grensesnittet med samme navn. Legg til grensesnittet **Luftfuktighet** på en temperatursensor som også måler luftfuktighet. Slå på **Rapporter status** for hver av dem.

Sensorer tar ikke imot kommandoer: flyten din sender målingene deres til en statusnode.

## Dette kan du si {#say}

```say
"Alexa, what is the temperature in the lounge?"
"Alexa, is Back Door open?"
```

Amazon oppgir ingen talekommando for luftfuktighet: Alexa får målingen, og Alexa-appen viser den sammen med enheten.

En bevegelses- eller kontaktsensor kan også starte en rutine i Alexa: opprett en rutine i Alexa-appen og velg sensoren under **Smart Home** når du angir hva som starter den.

## I Google Home {#google}

Google viser temperatur-, fuktighets-, bevegelses- og kontaktsensorer i Google Home-appen, med målingene deres. En bevegelsessensor vises som opptatt eller ikke opptatt.

```say
"Hey Google, hva er temperaturen i stua?"
```

En ny sensor viser en måling først når flyten din har sendt en. Fram til da viser Google den som ikke klar.

## Flyten {#flow}

Tre rader, én per sensor. Hver rad lytter på et Tasmota-topic og sender målingen til statusnoden for den sensoren. Velg en annen enhet i hver statusnode. Den første raden sender også luftfuktigheten når sensoren måler den.

```flow sensors
```

## Dette sender du {#state}

| Sensor | Status som skal sendes |
|---|---|
| Temperatur | `{ "temperature": 21.5 }` i enhetens skala |
| Luftfuktighet | `{ "humidity": 48 }`, den relative luftfuktigheten fra 0 til 100 (krever Node-RED-nodene 0.6.0) |
| Bevegelse | `{ "motion": "DETECTED" }` eller `"NOT_DETECTED"` |
| Kontakt | `{ "contact": "DETECTED" }` (åpen) eller `"NOT_DETECTED"` (lukket) |

Amazon ber om minst 30 sekunder mellom `DETECTED` og `NOT_DETECTED` fra en bevegelsessensor (se [Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html)). Mange sensorer venter så lenge av seg selv. Hvis din går tilbake tidligere, holder du `NOT_DETECTED` tilbake i flyten din, for eksempel med en trigger-node.

For de fleste automatiseringer er Node-RED selv raskere og mer pålitelig enn en rutine i Alexa: bruk Alexa når du vil at den skal si noe eller styre enheter som bare Alexa kjenner.
