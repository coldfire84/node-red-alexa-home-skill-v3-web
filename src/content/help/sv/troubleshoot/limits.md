---
title: Du har nått en gräns
summary: Gränserna per konto och enhet, och när de återställs.
order: 5
source: 2
contexts: limits
related: troubleshoot/not-responding, devices/change-and-delete
---

Gränserna skyddar tjänsten och håller den snabb och pålitlig för alla. Det är mycket osannolikt att du når dem i vardaglig användning. Det kan hända att du når dem när du testar.

| Vad | Gräns |
|---|---|
| Enheter per konto | 300, det högsta Alexa tillåter |
| Statusförfrågningar från Alexa (till exempel när en enhet är öppen i Alexa-appen) | 250 per enhet och timme |
| Förfrågningar från Google (kommandon och status) | 1 000 per konto och timme |
| Länkning av Alexa-skillen | 20 per konto och timme |

Kommandon räknas inte in i Alexas statusgräns. Inloggning, registrering och andra sidor har också gränser per adress, som skydd mot missbruk.

## När du når en gräns {#reached}

- **Statusförfrågningar från Alexa:** Alexa-appen kan inte visa enhetens status förrän timmen har gått. Felsökningspanelen (debug) i Node-RED visar en varning. Låt inte Alexa-appen stå öppen på en enhet länge.
- **Förfrågningar från Google:** Google nekas tills timmen har gått.
- **Länkning:** vänta en timme innan du länkar igen.

Gränserna kan ändras utan förvarning.
