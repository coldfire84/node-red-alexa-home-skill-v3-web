---
title: "Wiadomości dla każdego interfejsu"
summary: Co zawierają msg.command i msg.payload dla każdego polecenia.
order: 1
source: 1
related: reference/state-messages, devices/types
---

Każda wiadomość z węzła **alexa-smart-home-v3** ma `msg.command` (polecenie) i `msg.payload` (jego wartość), takie same dla Alexy i Google, jeśli oboje wysyłają dane polecenie. Ma też `msg.name` (nazwę urządzenia) i `msg.acknowledge`.

Wiadomości od Alexy mają też `msg.extraInfo`, które zwykle jest puste. Wiadomości od Google mają `msg.params`, które zawiera własne parametry Google. Zachowaj `msg._messageId`, `msg._endpointId` i `msg._confId`, jeśli wysyłasz wiadomość do węzła odpowiedzi.

| Interfejs | msg.command | msg.payload | Od kogo |
|---|---|---|---|
| Zasilanie | `TurnOn`, `TurnOff` | `"ON"`, `"OFF"` | Oba |
| Jasność | `SetBrightness` | od 0 do 100 | Oba |
| Jasność | `AdjustBrightness` | od -100 do 100 | Alexa |
| Kolor | `SetColor` | `{ hue: 0-360, saturation: 0-1, brightness: 0-1 }` | Oba |
| Temperatura barwowa | `SetColorTemperature` | kelwiny, np. 2700 | Oba |
| Temperatura barwowa | `IncreaseColorTemperature`, `DecreaseColorTemperature` | to samo co msg.command | Alexa |
| Procent | `SetPercentage`, `AdjustPercentage` | od 0 do 100, od -100 do 100 | Alexa |
| Zakres | `SetRangeValue` | od 0 do 100 (rolety), od 0 do 10 (inne); wentylatory w Google od `"S1"` do `"S10"` | Oba |
| Zakres | `AdjustRangeValue` | zmiana, np. -10 | Alexa |
| Termostat | `SetTargetTemperature` | temperatura | Oba |
| Termostat | `AdjustTargetTemperature` | zmiana, np. 1 lub -1 | Alexa |
| Termostat | `SetThermostatMode` | `AUTO`, `COOL`, `HEAT`, `ECO`, `OFF`, `ON` (Google) | Oba |
| Zamek | `Lock`, `Unlock` | to samo co msg.command | Oba |
| Scena | `Activate` | `"ON"` | Oba |
| Wejście | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Alexa |
| Kanał | `ChangeChannel` | `"101"` lub nazwa, np. `"BBC 1"` | Alexa |
| Odtwarzanie | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | to samo co msg.command | Alexa |
| Głośnik | `SetVolume` | od 0 do 100 | Oba |
| Głośnik, Głośnik (prosty) | `AdjustVolume` | zmiana; dla interfejsu Głośnik (prosty) liczba kroków | Alexa |
| Głośnik | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Polecenia termostatu od Alexy mają też `msg.temperatureScale` (`CELSIUS` lub `FAHRENHEIT`). Polecenia termostatu od Google są zawsze w stopniach Celsjusza.

Przykład dla „Alexa, set Bedroom Light to 80%”:

```json
{
  "name": "Bedroom Light",
  "command": "SetBrightness",
  "payload": 80,
  "acknowledge": true,
  "extraInfo": {}
}
```
