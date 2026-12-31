---
title: Solmu näyttää tilan disconnected
summary: Kun Node-RED ei saa yhteyttä palveluun.
order: 6
source: 3
related: start/install-nodes, troubleshoot/linking-fails
---

Node-RED-solmut yhdistävät palveluun käyttäjätunnuksellasi ja salasanallasi salatun yhteyden kautta.

1. **Onko tili vahvistettu?** Solmut eivät saa yhteyttä, ennen kuin sähköpostiosoitteesi on vahvistettu.
2. **Käyttäjätunnus ja salasana:** kaksoisnapsauta solmua, avaa tilisi kynäpainikkeella ja valitse **Check account**. Se kertoo, toimivatko käyttäjätunnus ja salasana ja montako laitetta tilillä on. Jos vaihdoit salasanasi tällä sivustolla, anna uusi salasana tähän.
3. **Palvelinnimet:** **MQTT Hostname** ja **Web API Hostname** kannattaa jättää ennalleen.
4. **Verkko:** Node-REDin on päästävä internetiin portissa 8883 (MQTT TLS:n yli) ja portissa 443 (HTTPS). Solmujen versio 0.5.0 käyttää vain porttia 8883 ja tarkistaa palvelimen varmenteen. Jos portti 8883 on estetty, solmut eivät saa yhteyttä. Vanhemmat versiot siirtyivät käyttämään porttia 1883 ilman salausta, mutta 0.5.0 ei tee niin koskaan.
5. **Versiot:** solmujen versio 0.5.0 tarvitsee Node-RED 4.1:n tai uudemman ja Node.js 22.9:n tai uudemman. Jos käytössäsi on vanhemmat versiot, pysy solmujen versiossa 0.4.
6. **Tarkista salasanasi:** avaa selaimessa [/api/v1/devices](/api/v1/devices) ja kirjaudu sisään käyttäjätunnuksellasi ja salasanallasi. Sinun pitäisi nähdä tekstisivu laitteistasi. Jos saat virheen, [palauta salasanasi](/lost-password).

Jos palvelu hylkää yhteyden, solmu näyttää syyn alapuolellaan, esimerkiksi "refused: not authorized". Node-REDin loki näyttää, mitä solmut tekevät, myös niiden version, kun ne muodostavat yhteyden. Katso [avun pyytäminen](/help/troubleshoot/asking-for-help).
