---
title: Asenna Node-RED-solmut
summary: Lisää solmut Node-REDiin ja kirjaudu sisään tililläsi.
order: 4
step: 3
source: 2
contexts: linking
---

## Asenna {#install}

1. Avaa Node-REDissä päävalikko (kolme viivaa oikeassa yläkulmassa) ja valitse **Manage palette**.
2. Avaa **Install**-välilehti ja hae `node-red-contrib-alexa-smart-home`.
3. Valitse **Install**. Solmut näkyvät paletissa **alexa**-ryhmässä.

![Node-RED-paletti, jossa solmuja haetaan ja asennetaan](/static/help/install-nodes.webp)

## Kirjaudu sisään {#sign-in}

1. Vedä **alexa-smart-home-v3**-solmu työtilaan ja kaksoisnapsauta sitä.
2. Lisää tili valitsemalla **Account**-kohdan vieressä oleva kynäpainike.
3. Anna käyttäjätunnuksesi [[username]] ja tämän sivuston salasanasi ja valitse sitten **Add**.
4. Valitse laitteesi **Device**-luettelosta. Jos lisäsit sen juuri, käytä luettelon vieressä olevaa päivityspainiketta.
5. Valitse **Done** ja sitten **Deploy**.

![Solmun tiliasetukset, joissa on käyttäjätunnus- ja salasanakentät](/static/help/account-config.webp)

```tip
Jätä **MQTT Hostname** ja **Web API Hostname** ennalleen. Lisäät tilisi kerran ja käytät sitä kaikissa työnkuluissa.
```

## Tarkista, että se toimii {#check}

Solmun alla näkyy vihreä piste ja teksti **connected**. Jos siinä lukee **disconnected**, katso [Solmu näyttää tilan disconnected](/help/troubleshoot/node-disconnected).

## Päivitä {#update}

1. Avaa Node-REDissä päävalikko ja valitse **Manage palette**.
2. Etsi **Nodes**-välilehdeltä `node-red-contrib-alexa-smart-home` ja valitse **update to** uuden versionumeron kohdalla.
3. Käynnistä Node-RED uudelleen, kun sitä pyydetään. Uusi versio on käytössä uudelleenkäynnistyksen jälkeen.

Kun Node-RED on taas yhteydessä, **Omat laitteet** näyttää uuden version kohdassa **Lisäosa**.
