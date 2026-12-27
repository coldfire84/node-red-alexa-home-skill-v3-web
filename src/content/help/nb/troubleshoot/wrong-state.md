---
title: Appen viser feil status
summary: Når Alexa- eller Google-appen viser et lys som av selv om det er på, eller en gammel temperatur.
order: 3
source: 1
related: state/report-state, reference/state-messages
---

Appene viser den siste statusen flyten din rapporterte. Hvis den er feil, rapporterer ikke flyten en endring.

1. **Er Rapporter status på** for enheten? Se [rapportere status](/help/state/report-state).
2. **Får statusnoden endringen?** Legg til en debug-node før statusnoden. Endringer som gjøres på selve enheten (knappen, en tidsbryter), trenger en out-of-band-oppdatering fra flyten din.
3. **Har meldingen riktig format?** Den må være `msg.payload.state` med riktige navn og verdier. Se [statusmeldinger](/help/reference/state-messages). Se etter advarsler i feilsøkingssidepanelet (debug) i Node-RED.
4. **Er `msg.acknowledge` true?** Når Auto Acknowledge er av, kommer kommandoer med `false`, og statusen deres blir ikke rapportert.
5. **Relative endringer:** "brighter" eller "raise the temperature" blir ikke gjort om til status. Rapporter heller verdien det endte med.
6. **Samme verdi to ganger:** en oppdatering som er lik den forrige, blir ignorert, så gjentatte små endringer kan gå tapt. Rapporter resultatet (`volume: 40`), ikke en endring (`volumeDelta: 5`).
