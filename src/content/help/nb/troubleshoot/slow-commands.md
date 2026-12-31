---
title: Kommandoer er trege eller mislykkes
summary: Hva delen Aktivitet i Min konto viser, og hva du kan endre.
order: 8
source: 2
contexts: troubleshoot
related: troubleshoot/not-responding, troubleshoot/node-disconnected, state/acknowledge
---

**Min konto** har en **Aktivitet**-del med de siste 20 kommandoene dine og hvor tiden går for en gjennomsnittlig kommando. Kommandoer bør besvares innen 1 sekund. Alexa slutter å vente etter omtrent 1,5 sekunder og Google Home etter 2 sekunder, så et tregt svar og et mislykket svar har ofte samme årsak.

## Hvor tiden går {#parts}

En kommando går gjennom tre deler:

- **Alexa-videresending:** Alexa-skillen sender kommandoen videre til denne tjenesten. Dette er et anslag, og Google Home har ingen videresending.
- **Denne tjenesten:** sender kommandoen videre til Node-RED og sender svaret tilbake.
- **Node-RED-en din og enheten:** fra kommandoen forlater denne tjenesten til flowen din svarer. Internettilkoblingen din, flowen din og enheten hører alle til denne delen.

## Når mesteparten av tiden går i Node-RED {#node-red}

Dette er det vanlige.

1. **Auto Acknowledge:** når den er på, svarer noden så snart kommandoen kommer. Når den er av, venter svaret på flowen din. Se [bekrefte kommandoer](/help/state/acknowledge).
2. **Trege steg i flowen:** en flow som venter på enheten eller kaller en annen tjeneste før den svarer, legger den tiden til hver kommando. Svar først, og gjør den trege delen etterpå.
3. **Tilkobling:** Node-RED på en travel eller ustabil tilkobling, eller på en datamaskin som går i dvale, svarer for sent. En Raspberry Pi på Wi-Fi med strømsparing på er et vanlig eksempel.

## Resultater i listen {#results}

- **Ikke svar i tide:** noden svarte ikke før Alexa eller Google Home sluttet å vente. Sjekk at noden viser connected, og at flowen din svarer.
- **Svarte for sent:** et svar kom etter at Alexa hadde sluttet å vente. Alexa hadde allerede sagt at enheten ikke svarer.
- **Node-RED frakoblet:** Node-RED var ikke tilkoblet da kommandoen kom, så tjenesten svarte med en gang. Se [Noden sier disconnected](/help/troubleshoot/node-disconnected).
- **Ingen bridge har denne enheten:** Node-RED er tilkoblet, men ingen av bridgene dine har en node for denne enheten, så tjenesten svarte med en gang. Legg til en node for den i Node-RED, eller slett enheten i **Mine enheter**.
- **Node-RED svarer ikke:** flere kommandoer på rad fikk ikke svar, så tjenesten svarer med en gang i noen minutter. Den prøver igjen én gang i minuttet.
- **Fant ikke enheten:** Alexa eller Google Home spurte etter en enhet som ikke lenger finnes i **Mine enheter**. Tjenesten sier til dem at den er slettet. Hvis Alexa fortsatt viser den, ber du Alexa om å finne enheter.
- **Feil i Node-RED:** flowen din svarte at kommandoen mislyktes.

## Hvor lenge det lagres {#history}

De daglige tallene lagres i 30 dager. De siste 20 kommandoene lagres bare i minnet og slettes når tjenesten starter på nytt. Se [personvernerklæringen](/privacy#account-history).
