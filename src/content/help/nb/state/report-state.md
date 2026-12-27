---
title: Vis status i Alexa- og Google-appen
summary: La appene vise om et lys er på, og la sensorer starte rutiner i Alexa.
order: 1
source: 1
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
2. **Når enheten endres av seg selv** (sin egen knapp, en tidsbryter, en annen app): send den nye statusen fra din egen function-node. Dette er en out-of-band-oppdatering:

```js
return { payload: { state: { power: msg.payload } }, acknowledge: true };
```

[Oppskriften for plugger](/help/recipes/plugs) viser begge. Bruk én statusnode per enhet, for den samme enheten som kommandonoden.

## Dette kan ikke statusnoden gjøre om {#limits}

- Relative endringer ("brighter", "warmer", "raise the temperature") blir ikke gjort om til status: regn ut den nye verdien i flyten din og send den.
- Scener, kanalbytter og avspilling har ingen status: ikke koble dem til statusnoden.
- Google sender viftehastigheter som `"S1"` til `"S10"`: gjør dem om til tall først.
- Ikke kopier `msg.command` inn i dine egne statusmeldinger.

## Når appene oppdateres {#when}

Lys, plugger, låser, termostater, vifter, persienner og (bare Alexa) kontakt- og bevegelsessensorer oppdateres med en gang i Alexa og Google. Andre enhetstyper viser den lagrede statusen når appen spør, for eksempel når du åpner enheten. En oppdatering som er lik den forrige, blir ignorert, og oppdateringer som sendes innen omtrent ett sekund etter hverandre, kan bli slått sammen.

Ikke alle grensesnitt har en status: se [statusmeldinger](/help/reference/state-messages).
