---
title: Solmujen asetukset
summary: Tili-, komento-, tila- ja vastaussolmujen asetukset.
order: 3
source: 1
related: start/install-nodes, state/acknowledge
---

Paketti `node-red-contrib-alexa-smart-home` lisää neljä solmua. Tämä sivu kuvaa version 0.4.68.

| Solmu | Mitä se tekee | Asetukset |
|---|---|---|
| Tili (määrityssolmu) | Kirjautuu palveluun | Username, Password, MQTT Hostname ja Web API Hostname (jätä ennalleen), Context Store (muistiin perustuva tallennus) |
| alexa-smart-home-v3 | Lähettää jokaisen laitteen komennon työnkulkuusi | Account, Device, Auto Acknowledge |
| alexa-smart-home-v3-state | Raportoi laitteen tilan | Account, Device |
| alexa-smart-home-v3-resp | Vastaa komentoon, kun Auto Acknowledge on pois päältä | ei asetuksia |

- Lisää tilisi kerran ja käytä sitä kaikissa työnkuluissa.
- Käytä yhtä komentosolmua ja yhtä tilasolmua laitetta kohden.
- Kun olet lisännyt laitteen tällä sivustolla, näet sen **Device**-luettelossa luettelon vieressä olevalla päivityspainikkeella.
- Jokaisen solmun alla näkyy **connected** tai **disconnected**.
