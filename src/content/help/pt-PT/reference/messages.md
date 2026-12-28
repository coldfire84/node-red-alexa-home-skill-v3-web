---
title: Mensagens de cada interface
summary: O que msg.command e msg.payload contêm em cada comando.
order: 1
source: 1
related: reference/state-messages, devices/types
---

Cada mensagem de um nó **alexa-smart-home-v3** tem `msg.command` (o comando) e `msg.payload` (o respetivo valor), iguais para a Alexa e o Google sempre que ambos enviam o comando. Tem também `msg.name` (o nome do dispositivo) e `msg.acknowledge`.

As mensagens da Alexa têm ainda `msg.extraInfo`, que normalmente está vazio. As mensagens do Google têm `msg.params`, que contém os parâmetros próprios do Google. Mantenha `msg._messageId`, `msg._endpointId` e `msg._confId` se enviar a mensagem para um nó de resposta.

| Interface | msg.command | msg.payload | Origem |
|---|---|---|---|
| Energia | `TurnOn`, `TurnOff` | `"ON"`, `"OFF"` | Ambos |
| Brilho | `SetBrightness` | de 0 a 100 | Ambos |
| Brilho | `AdjustBrightness` | de -100 a 100 | Alexa |
| Cor | `SetColor` | `{ hue: 0-360, saturation: 0-1, brightness: 0-1 }` | Ambos |
| Temperatura de cor | `SetColorTemperature` | kelvin, por exemplo 2700 | Ambos |
| Temperatura de cor | `IncreaseColorTemperature`, `DecreaseColorTemperature` | o mesmo que msg.command | Alexa |
| Percentagem | `SetPercentage`, `AdjustPercentage` | de 0 a 100, de -100 a 100 | Alexa |
| Intervalo | `SetRangeValue` | de 0 a 100 (estores), de 0 a 10 (outros); ventoinhas no Google de `"S1"` a `"S10"` | Ambos |
| Intervalo | `AdjustRangeValue` | uma alteração, por exemplo -10 | Alexa |
| Termóstato | `SetTargetTemperature` | uma temperatura | Ambos |
| Termóstato | `AdjustTargetTemperature` | uma alteração, por exemplo 1 ou -1 | Alexa |
| Termóstato | `SetThermostatMode` | `AUTO`, `COOL`, `HEAT`, `ECO`, `OFF`, `ON` (Google) | Ambos |
| Fechadura | `Lock`, `Unlock` | o mesmo que msg.command | Ambos |
| Cena | `Activate` | `"ON"` | Ambos |
| Entrada | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Alexa |
| Canal | `ChangeChannel` | `"101"` ou um nome como `"BBC 1"` | Alexa |
| Reprodução | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | o mesmo que msg.command | Alexa |
| Altifalante | `SetVolume` | de 0 a 100 | Ambos |
| Altifalante, Altifalante (básico) | `AdjustVolume` | uma alteração; passos no Altifalante (básico) | Alexa |
| Altifalante | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Os comandos de termóstato da Alexa têm também `msg.temperatureScale` (`CELSIUS` ou `FAHRENHEIT`). Os comandos de termóstato do Google vêm sempre em graus Celsius.

Um exemplo, para "Alexa, põe Bedroom Light a 80%":

```json
{
  "name": "Bedroom Light",
  "command": "SetBrightness",
  "payload": 80,
  "acknowledge": true,
  "extraInfo": {}
}
```
