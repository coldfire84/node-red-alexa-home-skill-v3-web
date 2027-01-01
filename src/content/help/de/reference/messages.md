---
title: Nachrichten für jede Schnittstelle
summary: Was msg.command und msg.payload bei jedem Befehl enthalten.
order: 1
source: 6
related: reference/state-messages, devices/types
---

Jede Nachricht von einem **alexa-smart-home-v3**-Node enthält `msg.command` (den Befehl) und `msg.payload` (seinen Wert), für Alexa und Google gleich, wo immer beide den Befehl senden. Sie enthält außerdem `msg.name` (den Namen des Geräts), `msg.topic` (die Einstellung Topic des Nodes, leer, solange Sie keine festlegen) und `msg.acknowledge`.

Nachrichten von Alexa enthalten außerdem `msg.extraInfo`, das meist leer ist. Nachrichten von Google enthalten `msg.params`, das die eigenen Parameter von Google enthält. Behalten Sie `msg._messageId`, `msg._endpointId` und `msg._confId` bei, wenn Sie die Nachricht an einen Antwort-Node senden.

| Schnittstelle | msg.command | msg.payload | Von |
|---|---|---|---|
| Ein/Aus | `TurnOn`, `TurnOff` | `"ON"`, `"OFF"` | Beide |
| Helligkeit | `SetBrightness` | 0 bis 100 | Beide |
| Helligkeit | `AdjustBrightness` | -100 bis 100 | Alexa |
| Farbe | `SetColor` | `{ hue: 0-360, saturation: 0-1, brightness: 0-1 }` | Beide |
| Farbtemperatur | `SetColorTemperature` | Kelvin, etwa 2700 | Beide |
| Farbtemperatur | `IncreaseColorTemperature`, `DecreaseColorTemperature` | dasselbe wie msg.command | Alexa |
| Prozent | `SetPercentage`, `AdjustPercentage` | 0 bis 100, -100 bis 100 | Alexa |
| Bereich | `SetRangeValue` | 0 bis 100 (Jalousien), 0 bis 10 (andere); Ventilatoren über Google `"S1"` bis `"S10"` | Beide |
| Bereich | `AdjustRangeValue` | eine Änderung, etwa -10 | Alexa |
| Thermostat | `SetTargetTemperature` | eine Temperatur | Beide |
| Thermostat | `AdjustTargetTemperature` | eine Änderung, etwa 1 oder -1 | Alexa |
| Thermostat | `SetThermostatMode` | `AUTO`, `COOL`, `HEAT`, `ECO`, `OFF`, `ON` (Google) | Beide |
| Schloss | `Lock`, `Unlock` | dasselbe wie msg.command | Beide |
| Szene | `Activate` | `"ON"` | Beide |
| Szene | `Deactivate` | `"OFF"` | Beide |
| Eingang | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Beide |
| Kanal | `ChangeChannel` | `"101"` oder ein Name wie `"BBC 1"` | Beide |
| Kanal | `SkipChannels` | um wie viele Kanäle gewechselt wird, etwa 1 oder -1 | Beide |
| Wiedergabe | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | dasselbe wie msg.command | Beide |
| Lautsprecher | `SetVolume` | 0 bis 100 | Beide |
| Lautsprecher | `AdjustVolume` | eine Änderung, etwa 10 oder -10; von Google eine Anzahl Stufen | Beide |
| Lautsprecher (einfach) | `AdjustVolume` | eine Anzahl Stufen, etwa 10 oder -10 | Alexa |
| Lautsprecher | `SetMute` | `"ON"`, `"OFF"` | Beide |
| Lautsprecher (einfach) | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Temperaturen für Thermostate kommen in der Skala des Geräts an, von beiden, und die Befehle enthalten außerdem `msg.temperatureScale`: `CELSIUS` oder `FAHRENHEIT`. Eine Anfrage in der anderen Skala wird vorher umgerechnet. Ein Fahrenheit-Thermostat, das mit Google verwendet wird, benötigt für die richtige Kennzeichnung Version 0.6.0 der Node-RED-Nodes.

- `ON` kommt nur von Google. Damit soll das Thermostat zu dem Modus zurückkehren, den es vor dem Ausschalten hatte. Der Status-Node akzeptiert `ON` nicht als Status: Schalten Sie Ihre Heizung auf ihren letzten Modus zurück und melden Sie diesen Modus, etwa `HEAT`. Siehe [Thermostate](/help/recipes/thermostats#on).
- Google sendet Wiedergabe als `Play`, `Pause`, `Stop`, `Next` und `Previous`.
- Google wechselt Kanäle nach Nummer. Alexa gibt auch den Namen eines Kanals an.
- Die Nodes geben `Deactivate` weiter, wenn Alexa oder Google es senden. Dieser Dienst richtet Szenen als solche ein, die sich nicht ausschalten lassen, daher kommt es normalerweise nicht an.
- Die Anfrage von Google, zum letzten Kanal zurückzukehren (`returnChannel`), wird nicht unterstützt: Sie wird als fehlgeschlagen beantwortet.
- Ein Befehl, den die Nodes nicht unterstützen, wird sofort als fehlgeschlagen beantwortet, und der Node zeigt eine Warnung, die ihn nennt.

Ein Beispiel für „Alexa, stelle Bedroom Light auf 80 %“:

```json
{
  "topic": "",
  "name": "Bedroom Light",
  "command": "SetBrightness",
  "payload": 80,
  "acknowledge": true,
  "extraInfo": {}
}
```
