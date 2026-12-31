---
title: Alexa siger, at enheden ikke svarer
summary: Tjek i rækkefølge, for én enhed eller for dem alle.
order: 1
source: 4
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

Indkreds først problemet.

- **Er alle enheder holdt op med at virke?** Start med tjek 1 til 3 for kontoen og forbindelsen til Node-RED.
- **Én enhed?** Start med tjek 4 til 7 for den enheds flow.
- **Har det aldrig virket?** Gå [Kom godt i gang](/help/start) igennem igen, trin for trin.

## 1. Kontrollér, at noden er forbundet {#connected}

Kig under en hvilken som helst **alexa-smart-home-v3**-node i Node-RED. Der skal stå **connected** med en grøn prik. Hvis ikke, så se [Noden siger disconnected](/help/troubleshoot/node-disconnected).

## 2. Kontrollér, at kommandoen når frem til Node-RED {#debug}

Tilføj en **debug**-node efter enhedens **alexa-smart-home-v3**-node, sæt den til at vise hele beskeden, og vælg Deploy. Giv stemmekommandoen igen, og hold øje med debug-sidepanelet.

- Hvis der kommer en besked, virker tjenesten og noden. Gå til tjek 4.
- Hvis der ikke kommer nogen besked, så gå til tjek 3.

## 3. Kontrollér, at kontoen er forbundet {#linked}

Åbn Alexa- eller Google Home-appen, og tjek, at skillen eller tjenesten stadig er forbundet. Hvis du har skiftet adgangskode eller fjernet forbindelserne, så forbind igen: [Forbind Alexa](/help/start/connect-alexa) eller [Forbind Google Home](/help/start/connect-google).

## 4. Kontrollér, at noden bekræfter kommandoen {#acknowledge}

Når **Auto Acknowledge** er slået fra, skal dit flow svare inden for 1 sekund. Alexa venter højst cirka 1,5 sekund og Google 2 sekunder, og derefter siger de, at enheden ikke svarer. Slå det til igen, eller se [bekræft kommandoer](/help/state/acknowledge).

## 5. Kontrollér indstillingen Rapportér status {#report-state}

Hvis **Rapportér status** er slået til, men dit flow aldrig sender status, viser Alexa måske, at enheden ikke svarer. Send status, eller slå Rapportér status fra. Se [rapportér status](/help/state/report-state).

## 6. Kontrollér enhedens navn {#renamed}

Alexa bruger det nye navn få sekunder efter, at du har gemt. Tjek, at det navn, du siger, passer med navnet under **Mine enheder**, og opdater rutiner, der brugte det gamle.

## 7. Kontrollér din egen MQTT-broker {#local-broker}

Hvis dine enheder bruger MQTT, skal brokeren på dit hjemmenetværk (for eksempel Mosquitto) køre. Hvis den er nede, når kommandoen frem til Node-RED, men ikke til enheden. Kig under dine **mqtt in**- og **mqtt out**-noder: der står **connected**, mens brokeren kører.

## Hvis det stadig ikke virker {#still}

Læs Node-RED-loggen. Noderne skriver der, hvad de gør, med advarsler, der fortæller, hvad der gik galt. Den står i terminalen, hvor Node-RED kører, eller med Docker kører du `docker logs -f` med navnet på din Node-RED-container.

Tjek, om du har nået en [grænse](/help/troubleshoot/limits), og se derefter [bed om hjælp](/help/troubleshoot/asking-for-help).
