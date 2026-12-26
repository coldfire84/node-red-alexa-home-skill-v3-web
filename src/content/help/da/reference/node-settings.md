---
title: Nodeindstillinger
summary: Indstillingerne for konto-, kommando-, status- og svar-noderne.
order: 3
source: 1
related: start/install-nodes, state/acknowledge
---

Pakken `node-red-contrib-alexa-smart-home` tilføjer fire noder. Denne side beskriver version 0.4.68.

| Node | Hvad den gør | Indstillinger |
|---|---|---|
| Konto (konfiguration) | Logger ind på tjenesten | Username, Password, MQTT Hostname og Web API Hostname (lad dem være, som de er), Context Store (et hukommelsesbaseret lager) |
| alexa-smart-home-v3 | Sender hver kommando til en enhed ind i dit flow | Account, Device, Auto Acknowledge |
| alexa-smart-home-v3-state | Melder en enheds status | Account, Device |
| alexa-smart-home-v3-resp | Svarer på en kommando, når Auto Acknowledge er slået fra | ingen |

- Tilføj din konto én gang, og brug den i alle flows.
- Brug én kommando-node og én status-node pr. enhed.
- Når du har tilføjet en enhed på dette websted, bruger du opdateringsknappen ved siden af listen **Device** for at se den.
- Hver node viser **connected** eller **disconnected** nedenunder.
