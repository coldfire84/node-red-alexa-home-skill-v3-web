---
title: Visa status i Alexa- och Google-apparna
summary: Låt apparna visa om en lampa är tänd, och låt sensorer starta rutiner i Alexa.
order: 1
source: 1
contexts: report-state
related: state/acknowledge, reference/state-messages, troubleshoot/wrong-state
---

Med statusrapportering kan Alexa- och Google Home-apparna visa dina enheters status, till exempel om en lampa är tänd eller hur varmt det är i rummet, och rutiner i Alexa kan starta från sensorer. Det är valfritt: röstkommandon fungerar utan det.

## Slå på Rapportera status {#turn-on}

1. Under **Mina enheter** väljer du **Redigera** för enheten.
2. Under **Statusrapportering** slår du på **Rapportera status** och väljer **Spara**.

```warning
Stäng av Rapportera status för enheter som du inte skickar status för. Annars frågar Alexa efter en status som aldrig ändras, och kan visa att enheten inte svarar.
```

## Skicka status från ditt flöde {#send}

Lägg till en **alexa-smart-home-v3-state**-nod för enheten och skicka meddelanden till den. Det finns två sätt, och de flesta flöden använder båda:

1. **Efter ett kommando:** koppla **alexa-smart-home-v3**-noden direkt till statusnoden. Statusnoden gör om kommandot till status åt dig, till exempel `TurnOn` till `power: "ON"`.
2. **När enheten ändras av sig själv** (dess egen knapp, en timer, en annan app): skicka den nya statusen från din egen function-nod. Det är en out-of-band-uppdatering:

```js
return { payload: { state: { power: msg.payload } }, acknowledge: true };
```

[Receptet för kontakter](/help/recipes/plugs) visar båda. Använd en statusnod per enhet, för samma enhet som dess kommandonod.

## Det som statusnoden inte kan göra om {#limits}

- Relativa ändringar ("brighter", "warmer", "raise the temperature") blir inte status: räkna ut det nya värdet i ditt flöde och skicka det.
- Scener, kanalbyten och uppspelning har ingen status: koppla dem inte till statusnoden.
- Google skickar fläkthastigheter som `"S1"` till `"S10"`: gör om dem till tal först.
- Kopiera inte `msg.command` till dina egna statusmeddelanden.

## När apparna uppdateras {#when}

Lampor, kontakter, lås, termostater, fläktar, persienner och (endast Alexa) kontakt- och rörelsesensorer uppdateras direkt i Alexa och Google. Andra enhetstyper visar den sparade statusen när appen frågar, till exempel när du öppnar enheten. En uppdatering som är identisk med den förra ignoreras, och uppdateringar som skickas inom ungefär en sekund från varandra kan slås ihop.

Alla gränssnitt har inte en status: se [statusmeddelanden](/help/reference/state-messages).
