---
title: Nodinställningar
summary: Inställningarna för konto-, kommando-, status- och svarsnoderna.
order: 3
source: 1
related: start/install-nodes, state/acknowledge
---

Paketet `node-red-contrib-alexa-smart-home` lägger till fyra noder. Den här sidan beskriver version 0.4.68.

| Nod | Vad den gör | Inställningar |
|---|---|---|
| Konto (konfiguration) | Loggar in på tjänsten | Username, Password, MQTT Hostname och Web API Hostname (låt dem vara som de är), Context Store (en minnesbaserad lagring) |
| alexa-smart-home-v3 | Skickar varje kommando för en enhet in i ditt flöde | Account, Device, Auto Acknowledge |
| alexa-smart-home-v3-state | Rapporterar en enhets status | Account, Device |
| alexa-smart-home-v3-resp | Svarar på ett kommando när Auto Acknowledge är avstängt | inga |

- Lägg till ditt konto en gång och använd det i alla flöden.
- Använd en kommandonod och en statusnod per enhet.
- När du har lagt till en enhet på den här webbplatsen använder du uppdateringsknappen bredvid listan **Device** för att se den.
- Varje nod visar **connected** eller **disconnected** under sig.
