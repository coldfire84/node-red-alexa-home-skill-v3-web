---
title: Appen viser den forkerte status
summary: Når Alexa- eller Google-appen viser et lys som slukket, selv om det er tændt, eller en gammel temperatur.
order: 3
source: 1
related: state/report-state, reference/state-messages
---

Appene viser den seneste status, dit flow har meldt. Hvis den er forkert, melder flowet ikke en ændring.

1. **Er Rapportér status slået til** for enheden? Se [rapportér status](/help/state/report-state).
2. **Får status-noden ændringen?** Tilføj en debug-node før status-noden. Ændringer, der sker på selve enheden (dens knap, en timer), kræver en out-of-band-opdatering fra dit flow.
3. **Har beskeden det rigtige format?** Den skal være `msg.payload.state` med de rigtige navne og værdier. Se [statusbeskeder](/help/reference/state-messages). Kig efter advarsler i debug-sidepanelet i Node-RED.
4. **Er `msg.acknowledge` true?** Når Auto Acknowledge er slået fra, kommer kommandoer med `false`, og deres status bliver ikke meldt.
5. **Relative ændringer:** "brighter" eller "raise the temperature" bliver ikke til status. Meld i stedet den værdi, der kommer ud af det.
6. **Samme værdi to gange:** en opdatering, der er identisk med den forrige, ignoreres, så gentagne små ændringer kan gå tabt. Meld resultatet (`volume: 40`), ikke en ændring (`volumeDelta: 5`).
