---
title: Alexa sanoo, että laite ei vastaa
summary: Tarkistukset järjestyksessä yhdelle laitteelle tai kaikille.
order: 1
source: 4
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

Rajaa ensin ongelma.

- **Lakkasivatko kaikki laitteet toimimasta?** Aloita tarkistuksista 1–3, jotka koskevat tiliä ja Node-RED-yhteyttä.
- **Yksi laite?** Aloita tarkistuksista 4–7, jotka koskevat kyseisen laitteen työnkulkua.
- **Eikö se ole koskaan toiminut?** Käy [Aloitus](/help/start)-ohjeet uudelleen läpi vaihe kerrallaan.

## 1. Tarkista, että solmu on yhdistetty {#connected}

Katso Node-REDissä minkä tahansa **alexa-smart-home-v3**-solmun alle. Siinä pitäisi lukea **connected** ja näkyä vihreä piste. Jos ei, katso [Solmu näyttää tilan disconnected](/help/troubleshoot/node-disconnected).

## 2. Tarkista, että komento saapuu Node-REDiin {#debug}

Lisää **debug**-solmu laitteen **alexa-smart-home-v3**-solmun perään, aseta se näyttämään koko viesti ja tee deploy. Anna äänikomento uudelleen ja seuraa debug-sivupalkkia.

- Jos viesti saapuu, palvelu ja solmu toimivat. Siirry tarkistukseen 4.
- Jos viestiä ei saavu, siirry tarkistukseen 3.

## 3. Tarkista, että tili on linkitetty {#linked}

Avaa Alexa- tai Google Home -sovellus ja tarkista, että taito tai palvelu on yhä linkitetty. Jos vaihdoit salasanasi tai poistit yhteydet, linkitä uudelleen: [Yhdistä Alexa](/help/start/connect-alexa) tai [Yhdistä Google Home](/help/start/connect-google).

## 4. Tarkista, että solmu kuittaa komennon {#acknowledge}

Kun **Auto Acknowledge** on pois päältä, työnkulkusi on vastattava 1 sekunnin kuluessa. Alexa lakkaa odottamasta noin 1,5 sekunnin ja Google 2 sekunnin jälkeen, ja sitten ne sanovat, että laite ei vastaa. Kytke se takaisin päälle tai katso [komentojen kuittaaminen](/help/state/acknowledge).

## 5. Tarkista Raportoi tila -asetus {#report-state}

Jos **Raportoi tila** on päällä, mutta työnkulkusi ei koskaan lähetä tilaa, Alexa saattaa näyttää, että laite ei vastaa. Lähetä tila tai kytke Raportoi tila pois päältä. Katso [tilan raportointi](/help/state/report-state).

## 6. Tarkista laitteen nimi {#renamed}

Alexa käyttää uutta nimeä muutama sekunti tallentamisen jälkeen. Tarkista, että sanomasi nimi vastaa **Omat laitteet** -sivulla olevaa nimeä, ja päivitä rutiinit, joissa käytettiin vanhaa nimeä.

## 7. Tarkista oma MQTT-välittäjäsi {#local-broker}

Jos laitteesi käyttävät MQTT:tä, kotiverkkosi välittäjän (esimerkiksi Mosquitto) on oltava käynnissä. Jos se ei toimi, komento saapuu Node-REDiin mutta ei laitteelle. Katso **mqtt in**- ja **mqtt out** -solmujesi alle: niissä lukee **connected**, kun välittäjä on käynnissä.

## Jos se ei vieläkään toimi {#still}

Lue Node-REDin loki. Solmut kirjoittavat sinne, mitä ne tekevät, ja varoitukset kertovat, mikä meni vikaan. Loki näkyy päätteessä, jossa Node-RED on käynnissä, tai Dockerissa suorita `docker logs -f` Node-RED-konttisi nimellä.

Tarkista, oletko saavuttanut jonkin [rajan](/help/troubleshoot/limits), ja katso sitten [avun pyytäminen](/help/troubleshoot/asking-for-help).
