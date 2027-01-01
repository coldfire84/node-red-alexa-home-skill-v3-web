---
title: "Wiadomości dla każdego interfejsu"
summary: Co zawierają msg.command i msg.payload dla każdego polecenia.
order: 1
source: 6
related: reference/state-messages, devices/types
---

Każda wiadomość z węzła **alexa-smart-home-v3** ma `msg.command` (polecenie) i `msg.payload` (jego wartość), takie same dla Alexy i Google, jeśli oboje wysyłają dane polecenie. Ma też `msg.name` (nazwę urządzenia), `msg.topic` (ustawienie Topic węzła, puste, jeśli go nie ustawisz) i `msg.acknowledge`.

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
| Scena | `Deactivate` | `"OFF"` | Oba |
| Wejście | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Oba |
| Kanał | `ChangeChannel` | `"101"` lub nazwa, np. `"BBC 1"` | Oba |
| Kanał | `SkipChannels` | o ile kanałów przejść, np. 1 lub -1 | Oba |
| Odtwarzanie | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | to samo co msg.command | Oba |
| Głośnik | `SetVolume` | od 0 do 100 | Oba |
| Głośnik | `AdjustVolume` | zmiana, np. 10 lub -10; od Google liczba kroków | Oba |
| Głośnik (prosty) | `AdjustVolume` | liczba kroków, np. 10 lub -10 | Alexa |
| Głośnik | `SetMute` | `"ON"`, `"OFF"` | Oba |
| Głośnik (prosty) | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Temperatury termostatu przychodzą w skali urządzenia, od obu, a polecenia mają też `msg.temperatureScale`: `CELSIUS` lub `FAHRENHEIT`. Żądanie w drugiej skali jest najpierw przeliczane. Termostat w stopniach Fahrenheita używany z Google wymaga węzłów Node-RED w wersji 0.6.0, aby oznaczenie skali było właściwe.

- `ON` przychodzi tylko od Google. Prosi termostat o powrót do trybu, który miał przed wyłączeniem. Węzeł stanu nie przyjmuje `ON` jako stanu: przełącz ogrzewanie z powrotem na ostatni tryb i zgłoś ten tryb, np. `HEAT`. Zobacz [termostaty](/help/recipes/thermostats#on).
- Z Google Odtwarzanie przychodzi jako `Play`, `Pause`, `Stop`, `Next` i `Previous`.
- Google zmienia kanały według numeru. Alexa podaje też nazwę kanału.
- Węzły przekazują `Deactivate`, gdy Alexa lub Google je wyśle. Ta usługa konfiguruje sceny jako takie, których nie da się wyłączyć, więc zwykle ono nie przychodzi.
- Żądanie Google, aby wrócić do ostatniego kanału (`returnChannel`), nie jest obsługiwane: odpowiedzią jest niepowodzenie.
- Na polecenie, którego węzły nie obsługują, od razu odpowiadają one niepowodzeniem, a węzeł pokazuje ostrzeżenie z jego nazwą.

Przykład dla „Alexa, set Bedroom Light to 80%”:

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
