---
title: Vis status i Alexa- og Google-appen
summary: Lad appene vise, om et lys er tændt, og lad sensorer starte rutiner i Alexa.
order: 1
source: 2
contexts: report-state
related: state/acknowledge, reference/state-messages, troubleshoot/wrong-state
---

Med statusrapportering kan Alexa- og Google Home-appen vise dine enheders status, for eksempel om et lys er tændt, eller hvor varmt der er i rummet, og rutiner i Alexa kan starte fra sensorer. Det er valgfrit: stemmekommandoer virker også uden.

## Slå Rapportér status til {#turn-on}

1. Under **Mine enheder** vælger du **Rediger** for enheden.
2. Under **Statusrapportering** slår du **Rapportér status** til og vælger **Gem**.

```warning
Slå Rapportér status fra for enheder, du ikke sender status for. Ellers spørger Alexa efter en status, der aldrig ændrer sig, og viser måske, at enheden ikke svarer.
```

## Send status fra dit flow {#send}

Tilføj en **alexa-smart-home-v3-state**-node til enheden, og send beskeder til den. Der er to måder, og de fleste flows bruger begge:

1. **Efter en kommando:** forbind **alexa-smart-home-v3**-noden direkte til status-noden. Status-noden laver kommandoen om til status for dig, for eksempel `TurnOn` til `power: "ON"`.
2. **Når enheden ændrer sig af sig selv** (dens egen knap, en timer, en anden app): send den nye status fra din egen function-node. Det er en out-of-band-opdatering. Den har ingen `msg.command`, så den behøver ingen `msg.acknowledge`:

```js
return { payload: { state: { power: msg.payload } } };
```

[Opskriften til stik](/help/recipes/plugs) viser begge dele. Brug én status-node pr. enhed, til den samme enhed som dens kommando-node.

## Hvad status-noden gør med kommandoer {#limits}

- Relative ændringer ("brighter", "warmer", "raise the temperature") lægges til den seneste status, noden meldte, og holdes inden for intervallet. Ved "warmer" og "cooler" går den ud fra en ændring på 500 kelvin: hvis dit flow ændrer lyset med en anden mængde, så meld den faktiske værdi.
- Når Node-RED starter, eller en deploy genstarter noderne, kender noden endnu ikke den aktuelle værdi. Indtil da melder den intet for lysstyrke og farvetemperatur og sender ændringen for procent, interval, lydstyrke og den ønskede temperatur. Send enhedens status én gang for at sætte den.
- Google sender ventilatorhastigheder som `"S1"` til `"S10"`. Status-noden melder dem som `rangeValue` 1 til 10. I status, som dit flow selv bygger, skal du bruge tallet.
- Scener, kanalskift og afspilning har ingen status. Status-noden ignorerer dem.
- Googles termostattilstand `ON` er ikke en status, noden accepterer: se [termostater](/help/recipes/thermostats#on).
- Kopiér ikke `msg.command` ind i dine egne statusbeskeder.

## Hvornår appene opdateres {#when}

Lys, stik, låse, termostater, ventilatorer, persienner og (kun Alexa) kontakt- og bevægelsessensorer opdateres med det samme i Alexa og Google. Andre enhedstyper viser den gemte status, når appen spørger, for eksempel når du åbner enheden.

Den første opdatering for en enhed sendes med det samme. Opdateringer i det næste halve sekund slås sammen og sendes samlet: en senere værdi erstatter en tidligere, og ændringer (navnene, der ender på Delta) lægges sammen. En gentagelse af den seneste status, dit flow sendte, ignoreres, undtagen for ændringer. Tjenesten ignorerer også en opdatering, der svarer til den status, den allerede har.

Ikke alle grænseflader har en status: se [statusbeskeder](/help/reference/state-messages).
