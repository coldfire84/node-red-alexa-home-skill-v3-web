---
title: Zigbee2MQTT
summary: Käytä Alexaa ja Google Homea Zigbee-laitteiden kanssa, joita käytät Zigbee2MQTT:n kautta, Node-REDin MQTT-solmujen avulla.
order: 2
source: 2
related: guides/mqtt-tasmota, guides/home-assistant, recipes/lights
---

[Zigbee2MQTT](https://www.zigbee2mqtt.io/) tuo jokaisen Zigbee-laitteen kotisi MQTT-välittäjälle. Node-RED yhdistää samaan välittäjään, joten työnkulku voi muuttaa äänikomennon Zigbee2MQTT-viestiksi ja laitteen päivitykset tilaksi Alexa- ja Google-sovelluksia varten.

```note
Zigbee2MQTT ja laitteesi viestivät vain oman välittäjäsi kanssa. Node-RED-solmut ovat ainoa osa, joka ottaa yhteyttä tähän palveluun.
```

## Mitä tarvitset {#need}

- Zigbee2MQTT käynnissä ja yhdistettynä kotiverkkosi välittäjään (välittäjän käyttöönotosta kerrotaan oppaassa [MQTT-laitteet ja Tasmota](/help/guides/mqtt-tasmota)).
- Tämän palvelun solmut Node-REDissä: katso [Asenna Node-RED-solmut](/help/start/install-nodes).
- Täällä oleva laite jokaista ohjattavaa Zigbee-laitetta kohden, sillä nimellä, jonka sanot. Tässä oppaassa käytetään laitetta Valo / lamppu, jolla on Virta ja Kirkkaus.

## Näin työnkulku toimii {#shape}

```diagram
voice | Sinä puhut | "Alexa, set [[device]] to 40 percent"
workflow | Laitteesi solmu | Lähettää msg.command SetBrightness ja msg.payload 40
gear | Funktio | Muodostaa Zigbee2MQTT-viestin
broker | mqtt out | Julkaisee sen topicissa `zigbee2mqtt/[[topic]]/set`
light-bulb | Zigbee2MQTT | Säätää valon ja raportoi sitten sen uuden tilan
```

Työnkulun alarivi kuuntelee valon omaa topicia. Aina kun Zigbee2MQTT raportoi valon tilan, myös kun joku käyttää sen kytkintä, työnkulku lähettää uuden tilan tilasolmulle.

## Solmut {#nodes}

- **alexa-smart-home-v3**: vastaanottaa laitteesi komennot.
- **function** (Komento Zigbee2MQTT:lle): muuttaa jokaisen komennon JSON-viestiksi topicille `zigbee2mqtt/[[topic]]/set`.
- **mqtt out**: julkaisee sen välittäjällesi.
- **mqtt in**: kuuntelee valon topicia, ja sen tulosteeksi on asetettu jäsennetty JSON-objekti.
- **function** (Tila Zigbee2MQTT:stä): muuttaa raportin arvoiksi `power` ja `brightness`.
- **alexa-smart-home-v3-state**: lähettää tilan Alexalle ja Googlelle.

## Työnkulku {#flow}

```flow zigbee2mqtt
```

## Tuo se {#import}

1. Valitse **Kopioi työnkulku**, avaa sitten Node-REDissä päävalikko ja valitse **Import**. Liitä työnkulku ja valitse **Import**.
2. Kaksoisnapsauta kutakin **alexa-smart-home-v3**-solmua (ja sen tilasolmua), valitse tilisi ja laitteesi ja valitse sitten **Done**.
3. Valitse välittäjäsi kummassakin MQTT-solmussa. Työnkulku käyttää topicia [[topic]], joka on muodostettu laitteesi nimestä. Zigbee2MQTT käyttää sen sijaan laitteen friendly name -nimeä. Jos nämä kaksi nimeä eroavat, vaihda nimi ensimmäiseen funktioon ja **mqtt in** -solmuun.
4. Valitse **Deploy**. Laitteen solmun alla näkyy **connected**.

## Kokeile {#example}

Sano "Alexa, set [[device]] to 40 percent".

1. Laitteen solmu lähettää `msg.command`-arvon `SetBrightness` ja `msg.payload`-arvon `40`.
2. Funktio lähettää tämän topicille `zigbee2mqtt/[[topic]]/set`:

```json
{ "state": "ON", "brightness": 102 }
```

3. Zigbee2MQTT säätää valon ja julkaisee sen tilan topicissa `zigbee2mqtt/[[topic]]`, esimerkiksi `{ "state": "ON", "brightness": 102, "linkquality": 120 }`.
4. Toinen funktio lähettää tilasolmulle `{ "power": "ON", "brightness": 40 }`, ja Alexa- ja Google-sovellukset näyttävät valon päällä 40 %:n kirkkaudella.

```check
Avaa debug-sivupalkki ja lisää **debug**-solmu **mqtt in** -solmun perään. Jokainen valon muutos näkyy siellä. Jos mitään ei saavu, tarkista friendly name -nimi ja se, että molemmat MQTT-solmut käyttävät samaa välittäjää kuin Zigbee2MQTT.
```

## Muut Zigbee-laitteet {#other}

Sama työnkulku toimii pistokkeille, antureille ja kaihtimille, jos muutat kahta funktiota. Zigbee2MQTT luettelee kunkin laitteen ominaisuudet laitteen sivulla Zigbee2MQTT:n käyttöliittymässä kohdassa **Exposes**. Katso [tilaviestit](/help/reference/state-messages), niin näet nimet, jotka tilasolmu hyväksyy.
