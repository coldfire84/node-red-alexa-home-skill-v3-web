---
title: Du har nået en grænse
summary: Grænserne pr. konto og enhed, og hvornår de nulstilles.
order: 5
source: 2
contexts: limits
related: troubleshoot/not-responding, devices/change-and-delete
---

Grænserne beskytter tjenesten og holder den hurtig og pålidelig for alle. Det er meget usandsynligt, at du når dem i daglig brug. Du kan nå dem, mens du tester.

| Hvad | Grænse |
|---|---|
| Enheder pr. konto | 300, det højeste Alexa tillader |
| Statusforespørgsler fra Alexa (for eksempel en enhed, der er åben i Alexa-appen) | 250 pr. enhed i timen |
| Forespørgsler fra Google (kommandoer og status) | 1.000 pr. konto i timen |
| Forbindelse af Alexa-skillen | 20 pr. konto i timen |

Kommandoer tæller ikke med i Alexas statusgrænse. Login, oprettelse af konto og andre sider har også grænser pr. adresse for at beskytte mod misbrug.

## Når du når en grænse {#reached}

- **Statusforespørgsler fra Alexa:** Alexa-appen kan ikke vise enhedens status, før timen er gået. Debug-sidepanelet i Node-RED viser en advarsel. Lad ikke Alexa-appen stå åben på en enhed i lang tid.
- **Forespørgsler fra Google:** Google bliver afvist, til timen er gået.
- **Forbindelse:** vent en time, før du forbinder igen.

Grænserne kan ændres uden varsel.
