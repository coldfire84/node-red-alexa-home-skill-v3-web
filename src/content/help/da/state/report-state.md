---
title: Vis status i Alexa- og Google-appen
summary: Lad appene vise, om et lys er tændt, og lad sensorer starte rutiner i Alexa.
order: 1
source: 1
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
2. **Når enheden ændrer sig af sig selv** (dens egen knap, en timer, en anden app): send den nye status fra din egen function-node. Det er en out-of-band-opdatering:

```js
return { payload: { state: { power: msg.payload } }, acknowledge: true };
```

[Opskriften til stik](/help/recipes/plugs) viser begge dele. Brug én status-node pr. enhed, til den samme enhed som dens kommando-node.

## Det, status-noden ikke kan lave om {#limits}

- Relative ændringer ("brighter", "warmer", "raise the temperature") bliver ikke til status: regn den nye værdi ud i dit flow, og send den.
- Scener, kanalskift og afspilning har ingen status: forbind dem ikke til status-noden.
- Google sender ventilatorhastigheder som `"S1"` til `"S10"`: lav dem om til tal først.
- Kopiér ikke `msg.command` ind i dine egne statusbeskeder.

## Hvornår appene opdateres {#when}

Lys, stik, låse, termostater, ventilatorer, persienner og (kun Alexa) kontakt- og bevægelsessensorer opdateres med det samme i Alexa og Google. Andre enhedstyper viser den gemte status, når appen spørger, for eksempel når du åbner enheden. En opdatering, der er identisk med den forrige, ignoreres, og opdateringer, der sendes inden for cirka et sekund efter hinanden, kan blive slået sammen.

Ikke alle grænseflader har en status: se [statusbeskeder](/help/reference/state-messages).
