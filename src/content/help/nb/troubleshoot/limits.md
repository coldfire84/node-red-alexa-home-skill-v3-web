---
title: Du har nådd en grense
summary: Grensene per konto og enhet, og når de tilbakestilles.
order: 5
source: 3
contexts: limits
related: troubleshoot/not-responding, devices/change-and-delete
---

Grensene beskytter tjenesten og holder den rask og pålitelig for alle. Det er svært lite sannsynlig at du når dem ved vanlig bruk. Du kan nå dem mens du tester.

| Hva | Grense |
|---|---|
| Enheter per konto | 300, det meste Alexa tillater |
| Statusforespørsler fra Alexa (for eksempel når en enhet er åpen i Alexa-appen) | 250 per enhet per time |
| Forespørsler fra Google (kommandoer og status) | 1 000 per konto per time |
| Tilkobling av Alexa-skillen | 20 per konto per time |

Kommandoer teller ikke med i statusgrensen for Alexa. Pålogging, registrering og andre sider har også grenser per adresse, for å beskytte mot misbruk.

## Når du når en grense {#reached}

- **Statusforespørsler fra Alexa:** Alexa-appen kan ikke vise statusen til enheten før timen er omme. Feilsøkingssidepanelet (debug) i Node-RED viser en advarsel. Ikke la Alexa-appen stå åpen på en enhet lenge.
- **Forespørsler fra Google:** Google blir avvist til timen er omme.
- **Tilkobling:** vent en time før du kobler til igjen.

Grensene kan endres uten varsel.
