---
title: Vis status i Alexa- og Google-appen
summary: La appene vise om et lys er på, og la sensorer starte rutiner i Alexa.
order: 1
source: 2
contexts: report-state
related: state/acknowledge, reference/state-messages, troubleshoot/wrong-state
---

Med statusrapportering kan Alexa- og Google Home-appen vise statusen til enhetene dine, for eksempel om et lys er på eller hvor varmt det er i rommet, og rutiner i Alexa kan starte fra sensorer. Det er valgfritt: talekommandoer fungerer uten.

## Slå på Rapporter status {#turn-on}

1. Under **Mine enheter** velger du **Rediger** for enheten.
2. Under **Statusrapportering** slår du på **Rapporter status** og velger **Lagre**.

```warning
Slå av Rapporter status for enheter du ikke sender status for. Ellers spør Alexa etter en status som aldri endres, og kan vise at enheten ikke svarer.
```

## Send status fra flyten din {#send}

Legg til en **alexa-smart-home-v3-state**-node for enheten og send meldinger til den. Det finnes to måter, og de fleste flyter bruker begge:

1. **Etter en kommando:** koble **alexa-smart-home-v3**-noden rett til statusnoden. Statusnoden gjør kommandoen om til status for deg, for eksempel `TurnOn` til `power: "ON"`.
2. **Når enheten endres av seg selv** (sin egen knapp, en tidsbryter, en annen app): send den nye statusen fra din egen function-node. Dette er en out-of-band-oppdatering. Den har ingen `msg.command`, så den trenger ingen `msg.acknowledge`:

```js
return { payload: { state: { power: msg.payload } } };
```

[Oppskriften for plugger](/help/recipes/plugs) viser begge. Bruk én statusnode per enhet, for den samme enheten som kommandonoden.

## Dette gjør statusnoden med kommandoer {#limits}

- Relative endringer ("brighter", "warmer", "raise the temperature") legges til den siste statusen noden rapporterte, og holdes innenfor området. For "warmer" og "cooler" regner den med en endring på 500 kelvin: hvis flyten din endrer lyset med en annen mengde, rapporterer du den faktiske verdien.
- Etter at Node-RED starter, eller en deploy starter nodene på nytt, vet noden ikke den nåværende verdien ennå. Fram til da rapporterer den ingenting for lysstyrke og fargetemperatur, og sender endringen for prosent, område, volum og måltemperaturen. Send statusen til enheten én gang for å sette den.
- Google sender viftehastigheter som `"S1"` til `"S10"`. Statusnoden rapporterer dem som `rangeValue` 1 til 10. I status som flyten din bygger selv, bruker du tallet.
- Scener, kanalbytter og avspilling har ingen status. Statusnoden ignorerer dem.
- Termostatmodusen `ON` fra Google er ikke en status noden godtar: se [termostater](/help/recipes/thermostats#on).
- Ikke kopier `msg.command` inn i dine egne statusmeldinger.

## Når appene oppdateres {#when}

Lys, plugger, låser, termostater, vifter, persienner og (bare Alexa) kontakt- og bevegelsessensorer oppdateres med en gang i Alexa og Google. Andre enhetstyper viser den lagrede statusen når appen spør, for eksempel når du åpner enheten.

Den første oppdateringen for en enhet sendes med en gang. Oppdateringer i det neste halve sekundet slås sammen og sendes samlet: en senere verdi erstatter en tidligere, og endringer (navnene som slutter på Delta) legges sammen. En gjentakelse av den siste statusen flyten din sendte, blir ignorert, unntatt for endringer. Tjenesten ignorerer også en oppdatering som er lik statusen den allerede har.

Ikke alle grensesnitt har en status: se [statusmeldinger](/help/reference/state-messages).
