---
title: Zigbee2MQTT
summary: Nutzen Sie Alexa und Google Home mit Zigbee-Geräten, die Sie über Zigbee2MQTT betreiben, mit den MQTT-Nodes von Node-RED.
order: 2
source: 2
related: guides/mqtt-tasmota, guides/home-assistant, recipes/lights
---

[Zigbee2MQTT](https://www.zigbee2mqtt.io/) bringt jedes Zigbee-Gerät auf den MQTT-Broker in Ihrem Zuhause. Node-RED verbindet sich mit demselben Broker. So kann ein Flow aus einem Sprachbefehl eine Zigbee2MQTT-Nachricht machen und aus den Meldungen des Geräts einen Status für die Alexa und Google Apps.

```note
Zigbee2MQTT und Ihre Geräte sprechen nur mit Ihrem eigenen Broker. Die Node-RED-Nodes sind der einzige Teil, der sich mit diesem Dienst verbindet.
```

## Was Sie brauchen {#need}

- Zigbee2MQTT, das läuft und mit einem Broker in Ihrem Heimnetz verbunden ist (wie Sie einen Broker einrichten, steht unter [MQTT-Geräte und Tasmota](/help/guides/mqtt-tasmota)).
- Die Nodes dieses Dienstes in Node-RED: siehe [Node-RED-Nodes installieren](/help/start/install-nodes).
- Hier ein Gerät für jedes Zigbee-Gerät, das Sie steuern möchten, mit dem Namen, den Sie sagen werden. Diese Anleitung verwendet ein Gerät vom Typ Licht/Glühbirne mit Ein/Aus und Helligkeit.

## So funktioniert der Flow {#shape}

```diagram
voice | Sie sprechen | „Alexa, stelle [[device]] auf 40 Prozent“
workflow | Der Node Ihres Geräts | Sendet msg.command SetBrightness und msg.payload 40
gear | Eine Funktion | Baut eine Zigbee2MQTT-Nachricht
broker | mqtt out | Veröffentlicht sie unter `zigbee2mqtt/[[topic]]/set`
light-bulb | Zigbee2MQTT | Stellt das Licht ein und meldet dann seinen neuen Status
```

Die untere Reihe des Flows hört auf das eigene Topic des Lichts. Jedes Mal, wenn Zigbee2MQTT das Licht meldet, auch nachdem jemand seinen Schalter benutzt hat, sendet der Flow den neuen Status an den Status-Node.

## Die Nodes {#nodes}

- **alexa-smart-home-v3**: empfängt die Befehle für Ihr Gerät.
- **function** (Befehl an Zigbee2MQTT): macht aus jedem Befehl eine JSON-Nachricht für das Topic `zigbee2mqtt/[[topic]]/set`.
- **mqtt out**: veröffentlicht sie auf Ihrem Broker.
- **mqtt in**: hört auf das Topic des Lichts, mit der Ausgabe als geparstes JSON-Objekt.
- **function** (Status von Zigbee2MQTT): macht aus der Meldung `power` und `brightness`.
- **alexa-smart-home-v3-state**: sendet diesen Status an Alexa und Google.

## Der Flow {#flow}

```flow zigbee2mqtt
```

## Importieren {#import}

1. Wählen Sie **Flow kopieren**, öffnen Sie dann in Node-RED das Hauptmenü und wählen Sie **Import**. Fügen Sie den Flow ein und wählen Sie **Import**.
2. Doppelklicken Sie auf jeden **alexa-smart-home-v3**-Node (und seinen Status-Node), wählen Sie Ihr Konto und Ihr Gerät und dann **Done**.
3. Wählen Sie in beiden MQTT-Nodes Ihren Broker. Der Flow verwendet das Topic [[topic]], gebildet aus dem Namen Ihres Geräts. Zigbee2MQTT verwendet stattdessen den Friendly Name des Geräts. Wenn sich die beiden Namen unterscheiden, ändern Sie den Namen in der ersten Funktion und im **mqtt in**-Node.
4. Wählen Sie **Deploy**. Unter dem Node des Geräts sehen Sie **connected**.

## Ausprobieren {#example}

Sagen Sie „Alexa, stelle [[device]] auf 40 Prozent“.

1. Der Node des Geräts sendet `msg.command` `SetBrightness` mit `msg.payload` `40`.
2. Die Funktion sendet Folgendes an das Topic `zigbee2mqtt/[[topic]]/set`:

```json
{ "state": "ON", "brightness": 102 }
```

3. Zigbee2MQTT stellt das Licht ein und veröffentlicht seinen Status unter `zigbee2mqtt/[[topic]]`, zum Beispiel `{ "state": "ON", "brightness": 102, "linkquality": 120 }`.
4. Die zweite Funktion sendet `{ "power": "ON", "brightness": 40 }` an den Status-Node, und die Alexa und Google Apps zeigen das Licht als eingeschaltet mit 40 % an.

```check
Öffnen Sie die Debug-Seitenleiste und fügen Sie hinter dem **mqtt in**-Node einen **debug**-Node hinzu. Jede Änderung des Lichts erscheint dort. Wenn nichts ankommt, prüfen Sie den Friendly Name und ob beide MQTT-Nodes denselben Broker wie Zigbee2MQTT verwenden.
```

## Andere Zigbee-Geräte {#other}

Derselbe Flow funktioniert für Steckdosen, Sensoren und Jalousien, wenn Sie die beiden Funktionen ändern. Zigbee2MQTT listet die Eigenschaften jedes Geräts auf dessen Seite im Zigbee2MQTT-Frontend unter **Exposes** auf. Unter [Statusnachrichten](/help/reference/state-messages) finden Sie die Namen, die der Status-Node akzeptiert.
