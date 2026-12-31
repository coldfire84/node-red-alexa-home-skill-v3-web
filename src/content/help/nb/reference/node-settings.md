---
title: Nodeinnstillinger
summary: Innstillingene for konto-, kommando-, status- og svarnodene.
order: 3
source: 2
related: start/install-nodes, state/acknowledge
---

Pakken `node-red-contrib-alexa-smart-home` legger til fire noder. Denne siden beskriver versjon 0.5.0, som krever Node-RED 4.1 eller nyere og Node.js 22.9 eller nyere. Redigeringsdialogen til hver node viser versjonen nederst.

| Node | Hva den gjør | Innstillinger |
|---|---|---|
| Konto (konfigurasjon) | Logger på tjenesten | Username, Password, MQTT Hostname og Web API Hostname (la dem stå som de er) |
| alexa-smart-home-v3 | Sender hver kommando for en enhet inn i flyten din | Account, Device, Auto Acknowledge, Topic (kopieres til `msg.topic`) |
| alexa-smart-home-v3-state | Rapporterer statusen til en enhet | Account, Device |
| alexa-smart-home-v3-resp | Svarer på en kommando når Auto Acknowledge er av | ingen |

- Legg til kontoen din én gang og bruk den i alle flyter.
- I innstillingene til kontoen tester **Check account** brukernavnet og passordet før du velger Deploy. Den viser hvor mange enheter kontoen har, eller hvorfor påloggingen mislyktes.
- Bruk én kommandonode og én statusnode per enhet.
- Listen **Device** lastes inn når du velger kontoen. Når du har lagt til en enhet på dette nettstedet, bruker du oppdateringsknappen ved siden av listen for å se den.
- Hver node viser **connected** eller **disconnected** under seg.

Versjon 0.5.0 har ingen innstilling Context Store og ingen innstilling for å sende status bare for utvalgte enheter. Nodene holder den siste statusen til hver enhet i minnet, og sender status bare for enheter på kontoen din. Flyter laget med eldre versjoner fortsetter å fungere.
