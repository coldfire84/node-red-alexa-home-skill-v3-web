---
title: Solmujen asetukset
summary: Tili-, komento-, tila- ja vastaussolmujen asetukset.
order: 3
source: 2
related: start/install-nodes, state/acknowledge
---

Paketti `node-red-contrib-alexa-smart-home` lisää neljä solmua. Tämä sivu kuvaa version 0.5.0, joka tarvitsee Node-RED 4.1:n tai uudemman ja Node.js 22.9:n tai uudemman. Kunkin solmun muokkausikkunan alareunassa näkyy versio.

| Solmu | Mitä se tekee | Asetukset |
|---|---|---|
| Tili (määrityssolmu) | Kirjautuu palveluun | Username, Password, MQTT Hostname ja Web API Hostname (jätä ennalleen) |
| alexa-smart-home-v3 | Lähettää jokaisen laitteen komennon työnkulkuusi | Account, Device, Auto Acknowledge, Topic (kopioidaan kenttään `msg.topic`) |
| alexa-smart-home-v3-state | Raportoi laitteen tilan | Account, Device |
| alexa-smart-home-v3-resp | Vastaa komentoon, kun Auto Acknowledge on pois päältä | ei asetuksia |

- Lisää tilisi kerran ja käytä sitä kaikissa työnkuluissa.
- Tilin asetuksissa **Check account** testaa käyttäjätunnuksen ja salasanan ennen kuin otat työnkulun käyttöön. Se näyttää, montako laitetta tilillä on, tai miksi kirjautuminen epäonnistui.
- Käytä yhtä komentosolmua ja yhtä tilasolmua laitetta kohden.
- **Device**-luettelo latautuu, kun valitset tilin. Kun olet lisännyt laitteen tällä sivustolla, näet sen luettelon vieressä olevalla päivityspainikkeella.
- Jokaisen solmun alla näkyy **connected** tai **disconnected**.

Versiossa 0.5.0 ei ole Context Store -asetusta eikä asetusta, jolla tila lähetetään vain luetelluille laitteille. Solmut pitävät kunkin laitteen viimeisimmän tilan muistissa ja lähettävät tilan vain tililläsi oleville laitteille. Vanhemmilla versioilla tehdyt työnkulut toimivat edelleen.
