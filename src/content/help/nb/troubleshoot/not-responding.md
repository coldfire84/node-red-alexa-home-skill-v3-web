---
title: Alexa sier at enheten ikke svarer
summary: Sjekker i rekkefølge, for én enhet eller for alle.
order: 1
source: 1
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

Snevre inn problemet først.

- **Har alle enheter sluttet å virke?** Begynn med kontoen og tilkoblingen til Node-RED: sjekk 1 til 3.
- **Én enhet?** Begynn med flyten for den enheten: sjekk 4 til 6.
- **Har det aldri virket?** Gå gjennom [Kom i gang](/help/start) på nytt.

## 1. Er noden tilkoblet? {#connected}

Se under en hvilken som helst **alexa-smart-home-v3**-node i Node-RED. Der skal det stå **connected** med en grønn prikk. Hvis ikke, se [Noden sier disconnected](/help/troubleshoot/node-disconnected).

## 2. Kommer kommandoen fram til Node-RED? {#debug}

Legg til en **debug**-node etter **alexa-smart-home-v3**-noden for enheten, sett den til å vise hele meldingen, og velg Deploy. Gi talekommandoen på nytt og følg med på feilsøkingssidepanelet.

- En melding kommer fram: tjenesten og noden er i orden. Gå til sjekk 4.
- Ingenting kommer fram: gå til sjekk 3.

## 3. Er kontoen koblet til? {#linked}

Åpne Alexa- eller Google Home-appen og sjekk at skillen eller tjenesten fortsatt er koblet til. Hvis du har endret passordet eller fjernet koblingene, kobler du til igjen: [Koble til Alexa](/help/start/connect-alexa) eller [Koble til Google Home](/help/start/connect-google).

## 4. Bekrefter noden kommandoen? {#acknowledge}

Når **Auto Acknowledge** er av, må flyten din svare innen 2 sekunder, ellers sier Alexa at enheten ikke svarer. Slå det på igjen, eller se [bekrefte kommandoer](/help/state/acknowledge).

## 5. Er Rapporter status på uten at det sendes status? {#report-state}

Hvis **Rapporter status** er på, men flyten din aldri sender status, kan Alexa vise at enheten ikke svarer. Send status, eller slå av Rapporter status: se [rapportere status](/help/state/report-state).

## 6. Har enheten fått nytt navn eller blitt endret? {#renamed}

Alexa bruker det nye navnet noen sekunder etter at du har lagret. Sjekk at navnet du sier, stemmer med navnet under **Mine enheter**, og oppdater rutiner som brukte det gamle.

## Står du fortsatt fast? {#still}

Sjekk om du har nådd en [grense](/help/troubleshoot/limits), og se deretter [be om hjelp](/help/troubleshoot/asking-for-help).
