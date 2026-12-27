---
title: Solmu näyttää tilan disconnected
summary: Kun Node-RED ei saa yhteyttä palveluun.
order: 6
source: 1
related: start/install-nodes, troubleshoot/linking-fails
---

Node-RED-solmut yhdistävät palveluun käyttäjätunnuksellasi ja salasanallasi salatun yhteyden kautta.

1. **Onko tili vahvistettu?** Solmut eivät saa yhteyttä, ennen kuin sähköpostiosoitteesi on vahvistettu.
2. **Käyttäjätunnus ja salasana:** kaksoisnapsauta solmua, avaa tilisi kynäpainikkeella ja anna ne uudelleen. Jos vaihdoit salasanasi tällä sivustolla, anna uusi salasana tähän.
3. **Palvelinnimet:** **MQTT Hostname** ja **Web API Hostname** kannattaa jättää ennalleen.
4. **Verkko:** Node-REDin on päästävä internetiin portissa 8883 (MQTT TLS:n yli) ja portissa 443 (HTTPS). Jos portti 8883 on estetty, solmujen versio 0.4.68 siirtyy käyttämään porttia 1883 ilman salausta; jotta yhteys pysyy salattuna, salli portti 8883 ja estä portti 1883.
5. **Tarkista salasanasi:** avaa selaimessa [/api/v1/devices](/api/v1/devices) ja kirjaudu sisään käyttäjätunnuksellasi ja salasanallasi. Sinun pitäisi nähdä tekstisivu laitteistasi. Jos saat virheen, [palauta salasanasi](/lost-password).

Node-REDin loki näyttää, mitä solmut tekevät, myös niiden version: katso [avun pyytäminen](/help/troubleshoot/asking-for-help).
