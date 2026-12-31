---
title: Noden sier disconnected
summary: Når Node-RED ikke kan koble seg til tjenesten.
order: 6
source: 3
related: start/install-nodes, troubleshoot/linking-fails
---

Node-RED-nodene kobler seg til tjenesten med brukernavnet og passordet ditt, over en kryptert tilkobling.

1. **Bekreftet konto?** Nodene kan ikke koble seg til før e-postadressen din er bekreftet.
2. **Brukernavn og passord:** dobbeltklikk på noden, åpne kontoen din med blyantknappen, og velg **Check account**. Den forteller deg om brukernavnet og passordet fungerer, og hvor mange enheter kontoen har. Hvis du har endret passordet på dette nettstedet, skriver du inn det nye her.
3. **Vertsnavn:** **MQTT Hostname** og **Web API Hostname** skal stå som de er.
4. **Nettverk:** Node-RED må nå internett på port 8883 (MQTT over TLS) og port 443 (HTTPS). Versjon 0.5.0 av nodene bruker bare port 8883 og sjekker sertifikatet til serveren. Hvis port 8883 er blokkert, kan ikke nodene koble seg til. Eldre versjoner falt tilbake til port 1883 uten kryptering, og 0.5.0 gjør aldri det.
5. **Versjoner:** versjon 0.5.0 av nodene krever Node-RED 4.1 eller nyere og Node.js 22.9 eller nyere. På eldre versjoner blir du på versjon 0.4.
6. **Sjekk passordet:** åpne [/api/v1/devices](/api/v1/devices) i nettleseren og logg på med brukernavnet og passordet ditt. Du skal se en side med tekst om enhetene dine. Hvis du får en feil, [tilbakestill passordet](/lost-password).

Hvis tjenesten avviser tilkoblingen, viser noden årsaken under seg, for eksempel "refused: not authorized". Node-RED-loggen viser hva nodene gjør, også versjonen deres når de kobler seg til. Se [be om hjelp](/help/troubleshoot/asking-for-help).
