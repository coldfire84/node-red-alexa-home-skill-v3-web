---
title: "Sensorer: temperatur, bevegelse og kontakt"
summary: Send sensormålinger til Alexa, for å spørre etter dem eller starte rutiner i Alexa.
order: 6
source: 1
related: state/report-state, reference/state-messages
---

**Enhetstyper:** Temperatursensor, Bevegelsessensor, Kontaktsensor, hver med grensesnittet med samme navn. Slå på **Rapporter status** for hver av dem. Google får ikke disse sensorene.

Sensorer tar ikke imot kommandoer: flyten din sender målingene deres til en statusnode.

## Dette kan du si {#say}

```say
"Alexa, what is the temperature in the lounge?"
"Alexa, is Back Door open?"
```

En bevegelses- eller kontaktsensor kan også starte en rutine i Alexa: opprett en rutine i Alexa-appen og velg sensoren under **Smart Home** når du angir hva som starter den.

## Flyten {#flow}

Tre rader, én per sensor. Hver rad lytter på et Tasmota-topic og sender målingen til statusnoden for den sensoren. Velg en annen enhet i hver statusnode.

```flow sensors
```

## Dette sender du {#state}

| Sensor | Status som skal sendes |
|---|---|
| Temperatur | `{ "temperature": 21.5 }` i enhetens skala |
| Bevegelse | `{ "motion": "DETECTED" }` eller `"NOT_DETECTED"` |
| Kontakt | `{ "contact": "DETECTED" }` (åpen) eller `"NOT_DETECTED"` (lukket) |

For de fleste automatiseringer er Node-RED selv raskere og mer pålitelig enn en rutine i Alexa: bruk Alexa når du vil at den skal si noe eller styre enheter som bare Alexa kjenner.
