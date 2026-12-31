---
title: Alexa sier at enheten ikke svarer
summary: Sjekker i rekkefølge, for én enhet eller for alle.
order: 1
source: 4
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

Snevre inn problemet først.

- **Har alle enheter sluttet å virke?** Begynn med sjekk 1 til 3, for kontoen og tilkoblingen til Node-RED.
- **Én enhet?** Begynn med sjekk 4 til 7, for flyten til den enheten.
- **Har det aldri virket?** Gå gjennom [Kom i gang](/help/start) på nytt, steg for steg.

## 1. Sjekk at noden er tilkoblet {#connected}

Se under en hvilken som helst **alexa-smart-home-v3**-node i Node-RED. Der skal det stå **connected** med en grønn prikk. Hvis ikke, se [Noden sier disconnected](/help/troubleshoot/node-disconnected).

## 2. Sjekk at kommandoen kommer fram til Node-RED {#debug}

Legg til en **debug**-node etter **alexa-smart-home-v3**-noden for enheten, sett den til å vise hele meldingen, og velg Deploy. Gi talekommandoen på nytt og følg med på feilsøkingssidepanelet.

- Hvis en melding kommer fram, fungerer tjenesten og noden. Gå til sjekk 4.
- Hvis ingen melding kommer fram, gå til sjekk 3.

## 3. Sjekk at kontoen er koblet til {#linked}

Åpne Alexa- eller Google Home-appen og sjekk at skillen eller tjenesten fortsatt er koblet til. Hvis du har endret passordet eller fjernet koblingene, kobler du til igjen: [Koble til Alexa](/help/start/connect-alexa) eller [Koble til Google Home](/help/start/connect-google).

## 4. Sjekk at noden bekrefter kommandoen {#acknowledge}

Når **Auto Acknowledge** er av, må flyten din svare innen 1 sekund. Alexa slutter å vente etter omtrent 1,5 sekunder og Google etter 2 sekunder, og sier da at enheten ikke svarer. Slå det på igjen, eller se [bekrefte kommandoer](/help/state/acknowledge).

## 5. Sjekk innstillingen Rapporter status {#report-state}

Hvis **Rapporter status** er på, men flyten din aldri sender status, kan Alexa vise at enheten ikke svarer. Send status, eller slå av Rapporter status. Se [rapportere status](/help/state/report-state).

## 6. Sjekk navnet på enheten {#renamed}

Alexa bruker det nye navnet noen sekunder etter at du har lagret. Sjekk at navnet du sier, stemmer med navnet under **Mine enheter**, og oppdater rutiner som brukte det gamle.

## 7. Sjekk din egen MQTT-broker {#local-broker}

Hvis enhetene dine bruker MQTT, må brokeren på hjemmenettverket ditt (for eksempel Mosquitto) kjøre. Hvis den er nede, kommer kommandoen fram til Node-RED, men ikke til enheten. Se under **mqtt in**- og **mqtt out**-nodene dine: der står det **connected** mens brokeren kjører.

## Hvis det fortsatt ikke virker {#still}

Les Node-RED-loggen. Nodene skriver det de gjør der, med advarsler som sier hva som gikk galt. Den finnes i terminalen der Node-RED kjører, eller med Docker kjører du `docker logs -f` med navnet på Node-RED-containeren din.

Sjekk om du har nådd en [grense](/help/troubleshoot/limits), og se deretter [be om hjelp](/help/troubleshoot/asking-for-help).
