---
title: Mensagens de cada interface
summary: O que msg.command e msg.payload contêm em cada comando.
order: 1
source: 6
related: reference/state-messages, devices/types
---

Cada mensagem de um nó **alexa-smart-home-v3** tem `msg.command` (o comando) e `msg.payload` (o respetivo valor), iguais para a Alexa e o Google sempre que ambos enviam o comando. Tem também `msg.name` (o nome do dispositivo), `msg.topic` (a definição Topic do nó, vazia a menos que defina uma) e `msg.acknowledge`.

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
| Cena | `Deactivate` | `"OFF"` | Ambos |
| Entrada | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Ambos |
| Canal | `ChangeChannel` | `"101"` ou um nome como `"BBC 1"` | Ambos |
| Canal | `SkipChannels` | quantos canais avançar ou recuar, por exemplo 1 ou -1 | Ambos |
| Reprodução | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | o mesmo que msg.command | Ambos |
| Altifalante | `SetVolume` | de 0 a 100 | Ambos |
| Altifalante | `AdjustVolume` | uma alteração, por exemplo 10 ou -10; do Google, um número de passos | Ambos |
| Altifalante (básico) | `AdjustVolume` | um número de passos, por exemplo 10 ou -10 | Alexa |
| Altifalante | `SetMute` | `"ON"`, `"OFF"` | Ambos |
| Altifalante (básico) | `SetMute` | `"ON"`, `"OFF"` | Alexa |

As temperaturas de termóstato chegam na escala do próprio dispositivo, de ambos, e os comandos têm também `msg.temperatureScale`: `CELSIUS` ou `FAHRENHEIT`. Um pedido feito na outra escala é convertido primeiro. Um termóstato em Fahrenheit usado com o Google precisa da versão 0.6.0 dos nós do Node-RED para ter a indicação certa.

- `ON` só vem do Google. Pede ao termóstato que volte ao modo que tinha antes de ser desligado. O nó de estado não aceita `ON` como estado: volte a pôr o aquecimento no último modo e comunique esse modo, como `HEAT`. Consulte [termóstatos](/help/recipes/thermostats#on).
- A Google envia Reprodução como `Play`, `Pause`, `Stop`, `Next` e `Previous`.
- O Google muda de canal por número. A Alexa também indica o nome de um canal.
- Os nós passam `Deactivate` quando a Alexa ou o Google o enviam. Este serviço configura as cenas como cenas que não podem ser desligadas, por isso normalmente não chega.
- O pedido do Google para voltar ao último canal (`returnChannel`) não é suportado: é respondido como falhado.
- Um comando que os nós não suportam é respondido de imediato como falhado, e o nó mostra um aviso com o nome dele.

Um exemplo, para "Alexa, põe Bedroom Light a 80%":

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
