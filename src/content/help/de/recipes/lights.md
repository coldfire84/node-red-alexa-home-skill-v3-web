---
title: "Licht: ein, aus und Helligkeit"
summary: Schalten Sie ein Licht ein und aus, stellen Sie seine Helligkeit ein und zeigen Sie seinen Status in den Alexa und Google Apps.
order: 1
source: 4
related: recipes/colour-lights, state/report-state, devices/types
device: BrightnessController
---

**Gerätetyp:** Licht/Glühbirne. **Schnittstellen:** Ein/Aus, Helligkeit. Funktioniert mit Alexa und Google. Schalten Sie für das Gerät **Status melden** ein.

## Was Sie sagen können {#say}

```say
„Alexa, schalte [[device]] ein“
„Hey Google, stelle [[device]] auf 40 Prozent“
„Alexa, dimme [[device]]“
```

## Der Flow {#flow}

Die Funktion macht aus jedem Befehl eine Nachricht für ein Licht mit Tasmota-Firmware, gesendet über MQTT. Für eine andere Art von Licht ändern Sie die Funktion, oder ersetzen Sie sie und den MQTT-Node durch die Nodes für Ihr Licht.

```flow lights
```

## Importieren {#import}

1. Wählen Sie **Flow kopieren**, öffnen Sie dann in Node-RED das Hauptmenü und wählen Sie **Import**. Fügen Sie den Flow ein und wählen Sie **Import**.
2. Doppelklicken Sie auf jeden **alexa-smart-home-v3**-Node (und seinen Status-Node), wählen Sie Ihr Konto und Ihr Gerät und dann **Done**.
3. Doppelklicken Sie auf **Send to the light** und wählen Sie Ihren MQTT-Broker. Die Funktion sendet an das Tasmota-Topic [[topic]], gebildet aus dem Namen Ihres Geräts. Wenn Ihr Licht ein anderes Topic verwendet, ändern Sie es in der Funktion.
4. Wählen Sie **Deploy**. Unter dem Node des Geräts sehen Sie **connected**.

## Was in Ihrem Flow ankommt {#messages}

| Sie sagen | msg.command | msg.payload |
|---|---|---|
| „schalte ein“ | `TurnOn` | `"ON"` |
| „schalte aus“ | `TurnOff` | `"OFF"` |
| „stelle auf 40 Prozent“ | `SetBrightness` | `40` |
| „heller“, „dimme“ (nur Alexa) | `AdjustBrightness` | `25` oder `-25` |

Jede Nachricht enthält außerdem `msg.name` (den Namen des Geräts) und `msg.acknowledge`. Siehe [Nachrichten für jede Schnittstelle](/help/reference/messages).

## Den Status des Lichts anzeigen {#state}

Der Flow sendet jeden Befehl auch an den Status-Node, damit die Alexa und Google Apps das Licht als ein- oder ausgeschaltet und mit der eingestellten Helligkeit anzeigen. Bei „heller“ und „dimme“ addiert der Status-Node die Änderung zur zuletzt gemeldeten Helligkeit. Mit Version 0.6.0 der Node-RED-Nodes behält er diese Helligkeit bei einem Deploy, und nach dem Start von Node-RED verwendet er die letzte Helligkeit, die der Dienst hat, sobald er die Geräteliste hat. Melden Sie, wenn möglich, die tatsächliche Helligkeit des Lichts aus Ihrem Flow (siehe [Status melden](/help/state/report-state)).
