---
title: Kommandoer er langsomme eller mislykkes
summary: Hvad afsnittet Aktivitet under Min konto viser, og hvad du kan ændre.
order: 8
source: 2
contexts: troubleshoot
related: troubleshoot/not-responding, troubleshoot/node-disconnected, state/acknowledge
---

**Min konto** har et afsnit **Aktivitet** med dine seneste 20 kommandoer og hvor tiden går for en gennemsnitlig kommando. Kommandoer bør besvares inden for 1 sekund. Alexa venter højst cirka 1,5 sekund og Google Home 2 sekunder, så et langsomt svar og et mislykket svar har ofte samme årsag.

## Hvor tiden går {#parts}

En kommando går gennem tre dele:

- **Alexa-videresendelse:** Alexa-skillen sender kommandoen videre til denne tjeneste. Tiden er anslået, og Google Home har ingen videresendelse.
- **Denne tjeneste:** sender kommandoen videre til Node-RED og sender svaret tilbage.
- **Din Node-RED og enhed:** fra kommandoen forlader denne tjeneste, til dit flow svarer. Din internetforbindelse, dit flow og enheden hører alle til denne del.

## Når det meste af tiden går i Node-RED {#node-red}

Det er det almindelige tilfælde.

1. **Auto Acknowledge:** når det er slået til, svarer noden, så snart kommandoen kommer. Når det er slået fra, venter svaret på dit flow. Se [bekræft kommandoer](/help/state/acknowledge).
2. **Langsomme trin i flowet:** et flow, der venter på enheden eller kalder en anden tjeneste, før det svarer, lægger den tid til hver kommando. Svar først, og gør derefter den langsomme del.
3. **Forbindelse:** Node-RED på en travl eller ustabil forbindelse eller på en computer, der går i dvale, svarer for sent. En Raspberry Pi på wi-fi med strømsparing slået til er et almindeligt eksempel.

## Resultater i listen {#results}

- **Intet svar i tide:** noden svarede ikke, før Alexa eller Google Home holdt op med at vente. Tjek, at der står connected under noden, og at dit flow svarer.
- **Svarede for sent:** et svar kom, efter at Alexa var holdt op med at vente. Alexa havde allerede sagt, at enheden ikke svarer.
- **Node-RED offline:** Node-RED var ikke forbundet, da kommandoen kom, så tjenesten svarede med det samme. Se [Noden siger disconnected](/help/troubleshoot/node-disconnected).
- **Ingen bridge har denne enhed:** Node-RED er online, men ingen af dine bridger har en node til denne enhed, så tjenesten svarede med det samme. Tilføj en node til den i Node-RED, eller slet enheden under Mine enheder.
- **Node-RED svarer ikke:** flere kommandoer i træk fik intet svar, så tjenesten svarer med det samme i nogle minutter. Den prøver igen én gang i minuttet.
- **Enhed ikke fundet:** Alexa eller Google Home spurgte efter en enhed, der ikke længere findes under Mine enheder. Tjenesten fortæller dem, at den er slettet. Hvis Alexa stadig viser den, så bed Alexa om at finde enheder.
- **Node-RED-fejl:** dit flow svarede, at kommandoen mislykkedes.

## Hvor længe det gemmes {#history}

De daglige tal gemmes i 30 dage. De seneste 20 kommandoer gemmes kun i hukommelsen og slettes, når tjenesten genstarter. Se [privatlivspolitikken](/privacy#account-history).
