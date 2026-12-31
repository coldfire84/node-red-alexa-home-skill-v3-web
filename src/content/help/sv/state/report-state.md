---
title: Visa status i Alexa- och Google-apparna
summary: Låt apparna visa om en lampa är tänd, och låt sensorer starta rutiner i Alexa.
order: 1
source: 2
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
2. **När enheten ändras av sig själv** (dess egen knapp, en timer, en annan app): skicka den nya statusen från din egen function-nod. Det är en out-of-band-uppdatering. Den har ingen `msg.command`, så den behöver ingen `msg.acknowledge`:

```js
return { payload: { state: { power: msg.payload } } };
```

[Receptet för kontakter](/help/recipes/plugs) visar båda. Använd en statusnod per enhet, för samma enhet som dess kommandonod.

## Vad statusnoden gör med kommandon {#limits}

- Relativa ändringar ("brighter", "warmer", "raise the temperature") läggs till den senaste status som noden rapporterade, och hålls inom intervallet. För "warmer" och "cooler" räknar den med en ändring på 500 kelvin: om ditt flöde ändrar lampan med en annan mängd, rapportera det verkliga värdet.
- När Node-RED startar, eller en deploy startar om noderna, känner noden inte till det aktuella värdet än. Till dess rapporterar den ingenting för ljusstyrka och färgtemperatur, och skickar ändringen för procent, intervall, volym och måltemperaturen. Skicka enhetens status en gång för att ställa in den.
- Google skickar fläkthastigheter som `"S1"` till `"S10"`. Statusnoden rapporterar dem som `rangeValue` 1 till 10. I status som ditt flöde bygger själv använder du talet.
- Scener, kanalbyten och uppspelning har ingen status. Statusnoden ignorerar dem.
- Googles termostatläge `ON` är inte en status som noden accepterar: se [termostater](/help/recipes/thermostats#on).
- Kopiera inte `msg.command` till dina egna statusmeddelanden.

## När apparna uppdateras {#when}

Lampor, kontakter, lås, termostater, fläktar, persienner och (endast Alexa) kontakt- och rörelsesensorer uppdateras direkt i Alexa och Google. Andra enhetstyper visar den sparade statusen när appen frågar, till exempel när du öppnar enheten.

Den första uppdateringen för en enhet skickas direkt. Uppdateringar under nästa halva sekund slås ihop och skickas tillsammans: ett senare värde ersätter ett tidigare, och ändringar (namnen som slutar på Delta) läggs ihop. En upprepning av den senaste status som ditt flöde skickade ignoreras, utom för ändringar. Tjänsten ignorerar också en uppdatering som stämmer med den status den redan har.

Alla gränssnitt har inte en status: se [statusmeddelanden](/help/reference/state-messages).
