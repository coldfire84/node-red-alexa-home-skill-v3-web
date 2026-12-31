---
title: MQTT-Geräte und Tasmota
summary: Betreiben Sie zu Hause einen kleinen MQTT-Broker für Geräte mit Tasmota-Firmware.
order: 1
source: 3
related: guides/zigbee2mqtt, guides/home-assistant, recipes/plugs, recipes/lights
---

Viele Rezepte in dieser Hilfe sprechen über MQTT mit Geräten, auf denen die Firmware [Tasmota](https://tasmota.github.io/docs/) läuft. Dasselbe funktioniert mit [ESPHome](https://esphome.io/) und mit selbst geschriebener Firmware. MQTT braucht einen Broker in Ihrem Heimnetz: ein kleines Programm, mit dem sich sowohl die Geräte als auch Node-RED verbinden.

```warning
Ihre Geräte verbinden sich mit Ihrem eigenen Broker, nie mit diesem Dienst. Nur die Node-RED-Nodes verbinden sich mit diesem Dienst, und sie kümmern sich selbst um diese Verbindung. Hinterlegen Sie Ihr Kontopasswort nicht auf einem Gerät.
```

## Ein Broker {#broker}

[Mosquitto](https://mosquitto.org/) ist eine beliebte Wahl. Er läuft auf einem kleinen, ständig eingeschalteten Computer, in Docker oder als Add-on von Home Assistant. Folgen Sie seiner eigenen Installationsanleitung und:

- verlangen Sie Benutzername und Passwort (setzen Sie `allow_anonymous false`),
- geben Sie jedem Gerät einen eigenen Benutzernamen, damit Sie eines entfernen können, ohne die anderen zu beeinträchtigen,
- lassen Sie ihn in Ihrem Heimnetz: Leiten Sie seinen Port nicht aus dem Internet weiter.

Damit ein Gerät die Topics eines anderen weder lesen noch ändern kann, fügen Sie eine ACL-Datei hinzu (`acl_file` in `mosquitto.conf`, siehe die [Mosquitto-Dokumentation](https://mosquitto.org/man/mosquitto-conf-5.html)). Geben Sie Node-RED jedes Topic und jedem Gerät nur seine eigenen:

```
user node-red
topic readwrite #

user kitchen-plug
topic readwrite +/kitchen-plug/#
```

Mosquitto liest die Datei beim Start oder wenn es zum Neuladen aufgefordert wird.

## Tasmota {#tasmota}

Öffnen Sie auf der Tasmota-Webseite jedes Geräts **Configuration** und dann **MQTT**, und geben Sie die Adresse Ihres Brokers, Benutzername und Passwort des Geräts sowie ein Topic wie `kitchen-plug` ein. Tasmota hört dann auf `cmnd/kitchen-plug/...` und meldet unter `stat/kitchen-plug/...` und `tele/kitchen-plug/...`. Siehe die [MQTT-Dokumentation von Tasmota](https://tasmota.github.io/docs/MQTT/).

## In Node-RED {#node-red}

Fügen Sie Ihren Broker einmal in einem beliebigen **mqtt in**- oder **mqtt out**-Node hinzu (die Stift-Schaltfläche neben **Server**). Die Rezepte verwenden einen Broker namens *Local MQTT broker* auf `localhost`: Ändern Sie ihn auf Ihren eigenen.

## ESPHome und eigene Firmware {#other-firmware}

ESPHome hat eine [MQTT-Komponente](https://esphome.io/components/mqtt.html): Geben Sie ihr die Adresse Ihres Brokers und einen Benutzernamen, dann veröffentlicht sie den Status jeder Entität und hört auf Befehle unter Topics mit dem Namen des Geräts. Für eigene Firmware wählen Sie pro Gerät ein Befehls-Topic und ein Status-Topic. In Node-RED hat der Flow denselben Aufbau wie die Tasmota-Rezepte: Eine Funktion macht aus jedem Befehl eine MQTT-Nachricht, und ein **mqtt in**-Node gibt den Status des Geräts zurück.

## Zigbee2MQTT und Home Assistant {#more}

- Zigbee-Geräte über Zigbee2MQTT: siehe [Zigbee2MQTT](/help/guides/zigbee2mqtt).
- Geräte, die Sie bereits in Home Assistant steuern: siehe [Home Assistant](/help/guides/home-assistant).
