---
title: Noden siger disconnected
summary: Når Node-RED ikke kan forbinde sig til tjenesten.
order: 6
source: 1
related: start/install-nodes, troubleshoot/linking-fails
---

Node-RED-noderne forbinder sig til tjenesten med dit brugernavn og din adgangskode over en krypteret forbindelse.

1. **Bekræftet konto?** Noderne kan ikke forbinde sig, før din e-mailadresse er bekræftet.
2. **Brugernavn og adgangskode:** dobbeltklik på noden, åbn din konto med blyantknappen, og indtast dem igen. Hvis du har skiftet adgangskode på dette websted, så indtast den nye her.
3. **Værtsnavne:** **MQTT Hostname** og **Web API Hostname** skal være, som de er.
4. **Netværk:** Node-RED skal kunne nå internettet på port 8883 (MQTT over TLS) og port 443 (HTTPS). Hvis port 8883 er blokeret, falder version 0.4.68 af noderne tilbage til port 1883 uden kryptering; for at holde forbindelsen krypteret skal du tillade 8883 og blokere 1883.
5. **Tjek din adgangskode:** åbn [/api/v1/devices](/api/v1/devices) i din browser, og log ind med dit brugernavn og din adgangskode. Du skal se en side med tekst om dine enheder. Hvis du får en fejl, så [nulstil din adgangskode](/lost-password).

Node-RED-loggen viser, hvad noderne gør, også deres version: se [bed om hjælp](/help/troubleshoot/asking-for-help).
