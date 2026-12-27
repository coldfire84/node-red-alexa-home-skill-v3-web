---
title: Nodeinnstillinger
summary: Innstillingene for konto-, kommando-, status- og svarnodene.
order: 3
source: 1
related: start/install-nodes, state/acknowledge
---

Pakken `node-red-contrib-alexa-smart-home` legger til fire noder. Denne siden beskriver versjon 0.4.68.

| Node | Hva den gjør | Innstillinger |
|---|---|---|
| Konto (konfigurasjon) | Logger på tjenesten | Username, Password, MQTT Hostname og Web API Hostname (la dem stå som de er), Context Store (et minnebasert lager) |
| alexa-smart-home-v3 | Sender hver kommando for en enhet inn i flyten din | Account, Device, Auto Acknowledge |
| alexa-smart-home-v3-state | Rapporterer statusen til en enhet | Account, Device |
| alexa-smart-home-v3-resp | Svarer på en kommando når Auto Acknowledge er av | ingen |

- Legg til kontoen din én gang og bruk den i alle flyter.
- Bruk én kommandonode og én statusnode per enhet.
- Når du har lagt til en enhet på dette nettstedet, bruker du oppdateringsknappen ved siden av listen **Device** for å se den.
- Hver node viser **connected** eller **disconnected** under seg.
