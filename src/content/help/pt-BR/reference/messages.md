---
title: "Mensagens de cada interface"
summary: O que msg.command e msg.payload trazem em cada comando.
order: 1
source: 2
related: reference/state-messages, devices/types
---

Toda mensagem de um nó **alexa-smart-home-v3** tem `msg.command` (o comando) e `msg.payload` (o valor dele), iguais para a Alexa e o Google sempre que os dois enviam o comando. Ela também tem `msg.name` (o nome do dispositivo) e `msg.acknowledge`.

As mensagens da Alexa também têm `msg.extraInfo`, que normalmente está vazio. As mensagens do Google têm `msg.params`, que contém os parâmetros do próprio Google. Mantenha `msg._messageId`, `msg._endpointId` e `msg._confId` se for enviar a mensagem a um nó de resposta.

| Interface | msg.command | msg.payload | Origem |
|---|---|---|---|
| Energia | `TurnOn`, `TurnOff` | `"ON"`, `"OFF"` | Os dois |
| Brilho | `SetBrightness` | 0 a 100 | Os dois |
| Brilho | `AdjustBrightness` | -100 a 100 | Alexa |
| Cor | `SetColor` | `{ hue: 0-360, saturation: 0-1, brightness: 0-1 }` | Os dois |
| Temperatura de cor | `SetColorTemperature` | kelvin, como 2700 | Os dois |
| Temperatura de cor | `IncreaseColorTemperature`, `DecreaseColorTemperature` | o mesmo que msg.command | Alexa |
| Porcentagem | `SetPercentage`, `AdjustPercentage` | 0 a 100, -100 a 100 | Alexa |
| Intervalo | `SetRangeValue` | 0 a 100 (persianas), 0 a 10 (outros); ventiladores no Google `"S1"` a `"S10"` | Os dois |
| Intervalo | `AdjustRangeValue` | uma variação, como -10 | Alexa |
| Termostato | `SetTargetTemperature` | uma temperatura | Os dois |
| Termostato | `AdjustTargetTemperature` | uma variação, como 1 ou -1 | Alexa |
| Termostato | `SetThermostatMode` | `AUTO`, `COOL`, `HEAT`, `ECO`, `OFF`, `ON` (Google) | Os dois |
| Fechadura | `Lock`, `Unlock` | o mesmo que msg.command | Os dois |
| Cena | `Activate` | `"ON"` | Os dois |
| Entrada | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Alexa |
| Canal | `ChangeChannel` | `"101"` ou um nome como `"BBC 1"` | Alexa |
| Reprodução | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | o mesmo que msg.command | Alexa |
| Alto-falante | `SetVolume` | 0 a 100 | Os dois |
| Alto-falante, Alto-falante (básico) | `AdjustVolume` | uma variação; passos no Alto-falante (básico) | Alexa |
| Alto-falante | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Os comandos de termostato da Alexa também têm `msg.temperatureScale` (`CELSIUS` ou `FAHRENHEIT`). Os comandos de termostato do Google são sempre em graus Celsius.

Um exemplo, para "Alexa, set Bedroom Light to 80%":

```json
{
  "name": "Bedroom Light",
  "command": "SetBrightness",
  "payload": 80,
  "acknowledge": true,
  "extraInfo": {}
}
```
