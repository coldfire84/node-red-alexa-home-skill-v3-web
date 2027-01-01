---
title: Appen viser den forkerte status
summary: Når Alexa- eller Google-appen viser et lys som slukket, selv om det er tændt, eller en gammel temperatur.
order: 3
source: 3
related: state/report-state, reference/state-messages
---

Appene viser den seneste status, dit flow har meldt. Hvis den er forkert, melder flowet ikke en ændring.

1. **Er Rapportér status slået til** for enheden? Se [rapportér status](/help/state/report-state).
2. **Får status-noden ændringen?** Tilføj en debug-node før status-noden. Ændringer, der sker på selve enheden (dens knap, en timer), kræver en out-of-band-opdatering fra dit flow.
3. **Har beskeden det rigtige format?** Den skal være `msg.payload.state` med de rigtige navne og værdier. Se [statusbeskeder](/help/reference/state-messages). Kig efter advarsler i debug-sidepanelet i Node-RED: status-noden siger, hvad der skal rettes, for eksempel `brightness must be a whole number from 0 to 100; got 500`.
4. **Er `msg.acknowledge` true?** Når Auto Acknowledge er slået fra, kommer kommandoer med `false`, og deres status bliver ikke meldt.
5. **Relative ændringer:** ved "brighter" eller "raise the temperature" lægger status-noden ændringen til den seneste status, den meldte. Version 0.6.0 af Node-RED-noderne beholder den status, når du laver en deploy, og efter at Node-RED er startet, bruger den den seneste status, tjenesten har, når den har hentet enhedslisten. Ældre versioner kender ikke status efter en start eller en deploy. Send enhedens faktiske status fra dit flow én gang, og efter hver ændring, der sker på selve enheden.
6. **Samme værdi to gange:** en gentagelse af den seneste status, dit flow sendte, ignoreres, og opdateringer inden for et halvt sekund efter hinanden slås sammen. Meld så vidt muligt resultatet (`volume: 40`) frem for en ændring (`volumeDelta: 5`), så appen viser den faktiske værdi.
