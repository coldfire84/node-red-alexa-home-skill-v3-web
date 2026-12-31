---
title: MQTT-laitteet ja Tasmota
summary: Käytä kotonasi pientä MQTT-välittäjää laitteille, joissa on Tasmota-laiteohjelmisto.
order: 1
source: 3
related: guides/zigbee2mqtt, guides/home-assistant, recipes/plugs, recipes/lights
---

Monet tämän ohjeen resepteistä ohjaavat [Tasmota](https://tasmota.github.io/docs/)-laiteohjelmistoa käyttäviä laitteita MQTT:n kautta. Sama toimii [ESPHomen](https://esphome.io/) ja itse kirjoittamasi laiteohjelmiston kanssa. MQTT tarvitsee kotiverkkoosi välittäjän (broker): pienen ohjelman, johon sekä laitteet että Node-RED yhdistävät.

```warning
Laitteesi yhdistävät omaan välittäjääsi, eivät koskaan tähän palveluun. Vain Node-RED-solmut yhdistävät tähän palveluun, ja ne hoitavat yhteyden puolestasi. Älä tallenna tilisi salasanaa mihinkään laitteeseen.
```

## Välittäjä {#broker}

[Mosquitto](https://mosquitto.org/) on suosittu vaihtoehto. Se toimii pienellä, aina päällä olevalla tietokoneella, Dockerissa tai Home Assistantin lisäosana. Noudata sen omaa asennusohjetta ja:

- vaadi käyttäjätunnus ja salasana (aseta `allow_anonymous false`),
- anna jokaiselle laitteelle oma käyttäjätunnus, jotta voit poistaa yhden vaikuttamatta muihin,
- pidä se kotiverkossasi: älä ohjaa sen porttia internetistä.

Jotta yksi laite ei voisi lukea tai muuttaa toisen laitteen topiceja, lisää ACL-tiedosto (`acl_file` tiedostossa `mosquitto.conf`, katso [Mosquitton dokumentaatio](https://mosquitto.org/man/mosquitto-conf-5.html)). Anna Node-REDille kaikki topicit ja kullekin laitteelle vain sen omat:

```
user node-red
topic readwrite #

user kitchen-plug
topic readwrite +/kitchen-plug/#
```

Mosquitto lukee tiedoston käynnistyessään tai kun sitä pyydetään lataamaan asetukset uudelleen.

## Tasmota {#tasmota}

Avaa kunkin laitteen Tasmota-verkkosivulla **Configuration** ja sitten **MQTT**, ja anna välittäjäsi osoite, laitteen käyttäjätunnus ja salasana sekä topic, esimerkiksi `kitchen-plug`. Tasmota kuuntelee sen jälkeen topicia `cmnd/kitchen-plug/...` ja raportoi topiceihin `stat/kitchen-plug/...` ja `tele/kitchen-plug/...`. Katso [Tasmotan MQTT-dokumentaatio](https://tasmota.github.io/docs/MQTT/).

## Node-REDissä {#node-red}

Lisää välittäjäsi kerran mihin tahansa **mqtt in**- tai **mqtt out** -solmuun (kynäpainike **Server**-kohdan vieressä). Reseptit käyttävät välittäjää nimeltä *Local MQTT broker* osoitteessa `localhost`: vaihda se omaksesi.

## ESPHome ja oma laiteohjelmisto {#other-firmware}

ESPHomessa on [MQTT-komponentti](https://esphome.io/components/mqtt.html): anna sille välittäjäsi osoite ja käyttäjätunnus, niin se julkaisee kunkin entiteetin tilan ja kuuntelee komentoja laitteen nimen alla olevissa topiceissa. Omaa laiteohjelmistoa varten valitse kullekin laitteelle komentotopic ja tilatopic. Node-REDissä työnkulku on samanlainen kuin Tasmota-resepteissä: funktio muuttaa jokaisen komennon MQTT-viestiksi, ja **mqtt in** -solmu välittää laitteen tilan takaisin.

## Zigbee2MQTT ja Home Assistant {#more}

- Zigbee-laitteet Zigbee2MQTT:n kautta: katso [Zigbee2MQTT](/help/guides/zigbee2mqtt).
- Laitteet, joita jo ohjaat Home Assistantissa: katso [Home Assistant](/help/guides/home-assistant).
