---
title: "Urządzenia MQTT i Tasmota"
summary: Uruchom w domu mały broker MQTT dla urządzeń z oprogramowaniem Tasmota.
order: 1
source: 3
related: guides/zigbee2mqtt, guides/home-assistant, recipes/plugs, recipes/lights
---

Wiele przepisów w tej pomocy komunikuje się przez MQTT z urządzeniami z oprogramowaniem [Tasmota](https://tasmota.github.io/docs/). To samo działa z [ESPHome](https://esphome.io/) i z oprogramowaniem, które piszesz sam. MQTT potrzebuje brokera w Twojej sieci domowej: małego programu, z którym łączą się zarówno urządzenia, jak i Node-RED.

```warning
Twoje urządzenia łączą się z Twoim własnym brokerem, nigdy z tą usługą. Z tą usługą łączą się tylko węzły Node-RED i to one obsługują to połączenie. Nie wpisuj hasła do konta w żadnym urządzeniu.
```

## Broker {#broker}

Popularnym wyborem jest [Mosquitto](https://mosquitto.org/). Działa na małym, stale włączonym komputerze, w Dockerze albo jako dodatek do Home Assistant. Postępuj zgodnie z jego instrukcją instalacji oraz:

- wymagaj nazwy użytkownika i hasła (ustaw `allow_anonymous false`),
- daj każdemu urządzeniu własną nazwę użytkownika, aby móc usunąć jedno bez wpływu na pozostałe,
- trzymaj broker w sieci domowej: nie przekierowuj jego portu z internetu.

Aby jedno urządzenie nie mogło czytać ani zmieniać tematów innego, dodaj plik ACL (`acl_file` w `mosquitto.conf`, zobacz [dokumentację Mosquitto](https://mosquitto.org/man/mosquitto-conf-5.html)). Daj Node-RED wszystkie tematy, a każdemu urządzeniu tylko jego własne:

```
user node-red
topic readwrite #

user kitchen-plug
topic readwrite +/kitchen-plug/#
```

Mosquitto wczytuje plik przy starcie albo wtedy, gdy każesz mu go przeładować.

## Tasmota {#tasmota}

Na stronie Tasmota każdego urządzenia otwórz **Configuration**, a potem **MQTT**, i wpisz adres brokera, nazwę użytkownika i hasło urządzenia oraz temat, np. `kitchen-plug`. Tasmota nasłuchuje wtedy na `cmnd/kitchen-plug/...` i raportuje na `stat/kitchen-plug/...` oraz `tele/kitchen-plug/...`. Zobacz [dokumentację MQTT Tasmoty](https://tasmota.github.io/docs/MQTT/).

## W Node-RED {#node-red}

Dodaj broker raz, w dowolnym węźle **mqtt in** lub **mqtt out** (przycisk z ołówkiem obok **Server**). Przepisy używają brokera o nazwie *Local MQTT broker* na `localhost`: zmień go na swój.

## ESPHome i własne oprogramowanie {#other-firmware}

ESPHome ma [komponent MQTT](https://esphome.io/components/mqtt.html): podaj adres brokera i nazwę użytkownika, a będzie publikować stan każdej encji i nasłuchiwać poleceń na tematach z nazwą urządzenia. We własnym oprogramowaniu wybierz dla każdego urządzenia temat poleceń i temat stanu. W Node-RED przepływ ma taki sam kształt jak w przepisach dla Tasmoty: funkcja zamienia każde polecenie w wiadomość MQTT, a węzeł **mqtt in** przekazuje z powrotem stan urządzenia.

## Zigbee2MQTT i Home Assistant {#more}

- Urządzenia Zigbee przez Zigbee2MQTT: zobacz [Zigbee2MQTT](/help/guides/zigbee2mqtt).
- Urządzenia, którymi już sterujesz w Home Assistant: zobacz [Home Assistant](/help/guides/home-assistant).
