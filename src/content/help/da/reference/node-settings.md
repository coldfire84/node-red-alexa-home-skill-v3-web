---
title: Nodeindstillinger
summary: Indstillingerne for konto-, kommando-, status- og svar-noderne.
order: 3
source: 2
related: start/install-nodes, state/acknowledge
---

Pakken `node-red-contrib-alexa-smart-home` tilføjer fire noder. Denne side beskriver version 0.5.0, som kræver Node-RED 4.1 eller nyere og Node.js 22.9 eller nyere. Redigeringsdialogen for hver node viser versionen nederst.

| Node | Hvad den gør | Indstillinger |
|---|---|---|
| Konto (konfiguration) | Logger ind på tjenesten | Username, Password, MQTT Hostname og Web API Hostname (lad dem være, som de er) |
| alexa-smart-home-v3 | Sender hver kommando til en enhed ind i dit flow | Account, Device, Auto Acknowledge, Topic (kopieres til `msg.topic`) |
| alexa-smart-home-v3-state | Melder en enheds status | Account, Device |
| alexa-smart-home-v3-resp | Svarer på en kommando, når Auto Acknowledge er slået fra | ingen |

- Tilføj din konto én gang, og brug den i alle flows.
- I kontoens indstillinger tester **Check account** brugernavnet og adgangskoden, før du vælger Deploy. Den viser, hvor mange enheder kontoen har, eller hvorfor login mislykkedes.
- Brug én kommando-node og én status-node pr. enhed.
- Listen **Device** indlæses, når du vælger kontoen. Når du har tilføjet en enhed på dette websted, bruger du opdateringsknappen ved siden af listen for at se den.
- Hver node viser **connected** eller **disconnected** nedenunder.

Version 0.5.0 har ingen indstilling Context Store og ingen indstilling til kun at sende status for udvalgte enheder. Noderne gemmer hver enheds seneste status i hukommelsen og sender kun status for enheder på din konto. Flows, der er lavet med ældre versioner, virker stadig.
