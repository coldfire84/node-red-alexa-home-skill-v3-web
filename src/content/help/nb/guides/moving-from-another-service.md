---
title: Bytte fra en annen tjeneste
summary: Kjør denne tjenesten ved siden av en annen, og flytt deretter enhetene dine over.
order: 4
source: 1
related: start/how-it-works
---

Nodene for denne tjenesten og nodene for andre lignende tjenester kan kjøre side om side, så du kan teste før du bytter.

1. Opprett en konto her og følg [Kom i gang](/help/start).
2. Legg til enhetene dine her. Gi dem andre navn mens begge tjenestene kjører, så Alexa vet hvilken du mener.
3. Sjekk flytene dine: denne tjenesten sender `msg.command` og `msg.payload` (se [meldinger](/help/reference/messages)), svarnoder bruker `msg.acknowledge`, og statusnoder forventer `msg.payload.state`.
4. Bytt ut nodene for den andre tjenesten med disse, og fjern deretter enhetene fra den andre tjenesten og fra Alexa-appen.

Tjenestene deler ingen data: du trenger en ny konto her og må legge inn enhetene dine på nytt.
