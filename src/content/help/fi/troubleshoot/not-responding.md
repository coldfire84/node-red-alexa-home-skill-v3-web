---
title: Alexa sanoo, että laite ei vastaa
summary: Tarkistukset järjestyksessä yhdelle laitteelle tai kaikille.
order: 1
source: 2
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

Rajaa ensin ongelma.

- **Lakkasivatko kaikki laitteet toimimasta?** Aloita tarkistuksista 1–3, jotka koskevat tiliä ja Node-RED-yhteyttä.
- **Yksi laite?** Aloita tarkistuksista 4–6, jotka koskevat kyseisen laitteen työnkulkua.
- **Eikö se ole koskaan toiminut?** Käy [Aloitus](/help/start)-ohjeet uudelleen läpi vaihe kerrallaan.

## 1. Onko solmu yhdistetty? {#connected}

Katso Node-REDissä minkä tahansa **alexa-smart-home-v3**-solmun alle. Siinä pitäisi lukea **connected** ja näkyä vihreä piste. Jos ei, katso [Solmu näyttää tilan disconnected](/help/troubleshoot/node-disconnected).

## 2. Saapuuko komento Node-REDiin? {#debug}

Lisää **debug**-solmu laitteen **alexa-smart-home-v3**-solmun perään, aseta se näyttämään koko viesti ja tee deploy. Anna äänikomento uudelleen ja seuraa debug-sivupalkkia.

- Jos viesti saapuu, palvelu ja solmu toimivat. Siirry tarkistukseen 4.
- Jos viestiä ei saavu, siirry tarkistukseen 3.

## 3. Onko tili linkitetty? {#linked}

Avaa Alexa- tai Google Home -sovellus ja tarkista, että taito tai palvelu on yhä linkitetty. Jos vaihdoit salasanasi tai poistit yhteydet, linkitä uudelleen: [Yhdistä Alexa](/help/start/connect-alexa) tai [Yhdistä Google Home](/help/start/connect-google).

## 4. Kuittaako solmu komennon? {#acknowledge}

Kun **Auto Acknowledge** on pois päältä, työnkulkusi on vastattava 2 sekunnin kuluessa, tai Alexa sanoo, että laite ei vastaa. Kytke se takaisin päälle tai katso [komentojen kuittaaminen](/help/state/acknowledge).

## 5. Onko Raportoi tila päällä, mutta tilaa ei lähetetä? {#report-state}

Jos **Raportoi tila** on päällä, mutta työnkulkusi ei koskaan lähetä tilaa, Alexa saattaa näyttää, että laite ei vastaa. Lähetä tila tai kytke Raportoi tila pois päältä. Katso [tilan raportointi](/help/state/report-state).

## 6. Onko laite nimetty uudelleen tai sitä muutettu? {#renamed}

Alexa käyttää uutta nimeä muutama sekunti tallentamisen jälkeen. Tarkista, että sanomasi nimi vastaa **Omat laitteet** -sivulla olevaa nimeä, ja päivitä rutiinit, joissa käytettiin vanhaa nimeä.

## Etkö vieläkään pääse eteenpäin? {#still}

Tarkista, oletko saavuttanut jonkin [rajan](/help/troubleshoot/limits), ja katso sitten [avun pyytäminen](/help/troubleshoot/asking-for-help).
