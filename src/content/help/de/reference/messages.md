---
title: Nachrichten für jede Schnittstelle
summary: Was msg.command und msg.payload bei jedem Befehl enthalten.
order: 1
source: 1
related: reference/state-messages, devices/types
---

Jede Nachricht von einem **alexa-smart-home-v3**-Node enthält `msg.command` (den Befehl) und `msg.payload` (seinen Wert), für Alexa und Google gleich, wo immer beide den Befehl senden. Sie enthält außerdem `msg.name` (den Namen des Geräts) und `msg.acknowledge`.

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
| Eingang | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Alexa |
| Kanal | `ChangeChannel` | `"101"` oder ein Name wie `"BBC 1"` | Alexa |
| Wiedergabe | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | dasselbe wie msg.command | Alexa |
| Lautsprecher | `SetVolume` | 0 bis 100 | Beide |
| Lautsprecher, Lautsprecher (einfach) | `AdjustVolume` | eine Änderung; Stufen bei Lautsprecher (einfach) | Alexa |
| Lautsprecher | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Thermostatbefehle von Alexa enthalten außerdem `msg.temperatureScale` (`CELSIUS` oder `FAHRENHEIT`). Thermostatbefehle von Google sind immer in Grad Celsius.

Ein Beispiel für „Alexa, stelle Bedroom Light auf 80 %“:

```json
{
  "name": "Bedroom Light",
  "command": "SetBrightness",
  "payload": 80,
  "acknowledge": true,
  "extraInfo": {}
}
```
