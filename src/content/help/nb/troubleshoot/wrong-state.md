---
title: Appen viser feil status
summary: Når Alexa- eller Google-appen viser et lys som av selv om det er på, eller en gammel temperatur.
order: 3
source: 3
related: state/report-state, reference/state-messages
---

Appene viser den siste statusen flyten din rapporterte. Hvis den er feil, rapporterer ikke flyten en endring.

1. **Er Rapporter status på** for enheten? Se [rapportere status](/help/state/report-state).
2. **Får statusnoden endringen?** Legg til en debug-node før statusnoden. Endringer som gjøres på selve enheten (knappen, en tidsbryter), trenger en out-of-band-oppdatering fra flyten din.
3. **Har meldingen riktig format?** Den må være `msg.payload.state` med riktige navn og verdier. Se [statusmeldinger](/help/reference/state-messages). Se etter advarsler i feilsøkingssidepanelet (debug) i Node-RED: statusnoden sier hva som må rettes, for eksempel `brightness must be a whole number from 0 to 100; got 500`.
4. **Er `msg.acknowledge` true?** Når Auto Acknowledge er av, kommer kommandoer med `false`, og statusen deres blir ikke rapportert.
5. **Relative endringer:** for "brighter" eller "raise the temperature" legger statusnoden endringen til den siste statusen den rapporterte. Versjon 0.6.0 av Node-RED-nodene beholder den statusen når du gjør en deploy, og etter at Node-RED har startet, bruker den den siste statusen tjenesten har, når den har fått enhetslisten. Eldre versjoner kjenner ikke statusen etter en oppstart eller en deploy. Send den faktiske statusen til enheten fra flyten din én gang, og etter hver endring som gjøres på selve enheten.
6. **Samme verdi to ganger:** en gjentakelse av den siste statusen flyten din sendte, blir ignorert, og oppdateringer innen et halvt sekund etter hverandre slås sammen. Rapporter resultatet (`volume: 40`) heller enn en endring (`volumeDelta: 5`) der du kan, så appen viser den faktiske verdien.
