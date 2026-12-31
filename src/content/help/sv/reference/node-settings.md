---
title: Nodinställningar
summary: Inställningarna för konto-, kommando-, status- och svarsnoderna.
order: 3
source: 2
related: start/install-nodes, state/acknowledge
---

Paketet `node-red-contrib-alexa-smart-home` lägger till fyra noder. Den här sidan beskriver version 0.5.0, som kräver Node-RED 4.1 eller senare och Node.js 22.9 eller senare. Redigeringsdialogen för varje nod visar versionen längst ner.

| Nod | Vad den gör | Inställningar |
|---|---|---|
| Konto (konfiguration) | Loggar in på tjänsten | Username, Password, MQTT Hostname och Web API Hostname (låt dem vara som de är) |
| alexa-smart-home-v3 | Skickar varje kommando för en enhet in i ditt flöde | Account, Device, Auto Acknowledge, Topic (kopieras till `msg.topic`) |
| alexa-smart-home-v3-state | Rapporterar en enhets status | Account, Device |
| alexa-smart-home-v3-resp | Svarar på ett kommando när Auto Acknowledge är avstängt | inga |

- Lägg till ditt konto en gång och använd det i alla flöden.
- I kontots inställningar testar **Check account** användarnamnet och lösenordet innan du väljer Deploy. Den visar hur många enheter kontot har, eller varför inloggningen misslyckades.
- Använd en kommandonod och en statusnod per enhet.
- Listan **Device** läses in när du väljer kontot. När du har lagt till en enhet på den här webbplatsen använder du uppdateringsknappen bredvid listan för att se den.
- Varje nod visar **connected** eller **disconnected** under sig.

Version 0.5.0 har ingen inställning Context Store och ingen inställning för att bara skicka status för utvalda enheter. Noderna håller varje enhets senaste status i minnet och skickar bara status för enheter på ditt konto. Flöden som gjorts med äldre versioner fortsätter att fungera.
