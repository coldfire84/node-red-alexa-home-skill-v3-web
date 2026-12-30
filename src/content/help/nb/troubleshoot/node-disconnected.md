---
title: Noden sier disconnected
summary: Når Node-RED ikke kan koble seg til tjenesten.
order: 6
source: 2
related: start/install-nodes, troubleshoot/linking-fails
---

Node-RED-nodene kobler seg til tjenesten med brukernavnet og passordet ditt, over en kryptert tilkobling.

1. **Bekreftet konto?** Nodene kan ikke koble seg til før e-postadressen din er bekreftet.
2. **Brukernavn og passord:** dobbeltklikk på noden, åpne kontoen din med blyantknappen, og skriv dem inn på nytt. Hvis du har endret passordet på dette nettstedet, skriver du inn det nye her.
3. **Vertsnavn:** **MQTT Hostname** og **Web API Hostname** skal stå som de er.
4. **Nettverk:** Node-RED må nå internett på port 8883 (MQTT over TLS) og port 443 (HTTPS). Hvis port 8883 er blokkert, faller versjon 0.4.68 av nodene tilbake til port 1883 uten kryptering. For å holde tilkoblingen kryptert tillater du 8883 og blokkerer 1883.
5. **Sjekk passordet:** åpne [/api/v1/devices](/api/v1/devices) i nettleseren og logg på med brukernavnet og passordet ditt. Du skal se en side med tekst om enhetene dine. Hvis du får en feil, [tilbakestill passordet](/lost-password).

Node-RED-loggen viser hva nodene gjør, også versjonen deres. Se [be om hjelp](/help/troubleshoot/asking-for-help).
