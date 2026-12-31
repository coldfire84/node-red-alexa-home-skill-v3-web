---
title: Noden siger disconnected
summary: Når Node-RED ikke kan forbinde sig til tjenesten.
order: 6
source: 3
related: start/install-nodes, troubleshoot/linking-fails
---

Node-RED-noderne forbinder sig til tjenesten med dit brugernavn og din adgangskode over en krypteret forbindelse.

1. **Bekræftet konto?** Noderne kan ikke forbinde sig, før din e-mailadresse er bekræftet.
2. **Brugernavn og adgangskode:** dobbeltklik på noden, åbn din konto med blyantknappen, og vælg **Check account**. Den fortæller dig, om brugernavnet og adgangskoden virker, og hvor mange enheder kontoen har. Hvis du har skiftet adgangskode på dette websted, så indtast den nye her.
3. **Værtsnavne:** **MQTT Hostname** og **Web API Hostname** skal være, som de er.
4. **Netværk:** Node-RED skal kunne nå internettet på port 8883 (MQTT over TLS) og port 443 (HTTPS). Version 0.5.0 af noderne bruger kun port 8883 og tjekker serverens certifikat. Hvis port 8883 er blokeret, kan noderne ikke forbinde sig. Ældre versioner faldt tilbage til port 1883 uden kryptering, og 0.5.0 gør det aldrig.
5. **Versioner:** version 0.5.0 af noderne kræver Node-RED 4.1 eller nyere og Node.js 22.9 eller nyere. Med ældre versioner skal du blive på version 0.4.
6. **Tjek din adgangskode:** åbn [/api/v1/devices](/api/v1/devices) i din browser, og log ind med dit brugernavn og din adgangskode. Du skal se en side med tekst om dine enheder. Hvis du får en fejl, så [nulstil din adgangskode](/lost-password).

Hvis tjenesten afviser forbindelsen, viser noden årsagen nedenunder, for eksempel "refused: not authorized". Node-RED-loggen viser, hvad noderne gør, også deres version, når de forbinder sig. Se [bed om hjælp](/help/troubleshoot/asking-for-help).
