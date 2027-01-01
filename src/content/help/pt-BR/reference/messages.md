---
title: "Mensagens de cada interface"
summary: O que msg.command e msg.payload trazem em cada comando.
order: 1
source: 6
related: reference/state-messages, devices/types
---

Toda mensagem de um nó **alexa-smart-home-v3** tem `msg.command` (o comando) e `msg.payload` (o valor dele), iguais para a Alexa e o Google sempre que os dois enviam o comando. Ela também tem `msg.name` (o nome do dispositivo), `msg.topic` (a configuração Topic do nó, vazia a menos que você defina uma) e `msg.acknowledge`.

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
| Cena | `Deactivate` | `"OFF"` | Os dois |
| Entrada | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Os dois |
| Canal | `ChangeChannel` | `"101"` ou um nome como `"BBC 1"` | Os dois |
| Canal | `SkipChannels` | quantos canais avançar ou voltar, como 1 ou -1 | Os dois |
| Reprodução | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | o mesmo que msg.command | Os dois |
| Alto-falante | `SetVolume` | 0 a 100 | Os dois |
| Alto-falante | `AdjustVolume` | uma variação, como 10 ou -10; do Google, um número de passos | Os dois |
| Alto-falante (básico) | `AdjustVolume` | um número de passos, como 10 ou -10 | Alexa |
| Alto-falante | `SetMute` | `"ON"`, `"OFF"` | Os dois |
| Alto-falante (básico) | `SetMute` | `"ON"`, `"OFF"` | Alexa |

As temperaturas do termostato chegam na escala do próprio dispositivo, dos dois, e os comandos também têm `msg.temperatureScale`: `CELSIUS` ou `FAHRENHEIT`. Um pedido feito na outra escala é convertido antes. Um termostato em Fahrenheit usado com o Google precisa da versão 0.6.0 dos nós do Node-RED para a identificação correta da escala.

- `ON` vem só do Google. Ele pede ao termostato que volte ao modo que tinha antes de ser desligado. O nó de estado não aceita `ON` como estado: volte o seu aquecimento ao último modo e informe esse modo, como `HEAT`. Veja [termostatos](/help/recipes/thermostats#on).
- O Google envia Reprodução como `Play`, `Pause`, `Stop`, `Next` e `Previous`.
- O Google muda de canal pelo número. A Alexa também informa o nome do canal.
- Os nós repassam `Deactivate` quando a Alexa ou o Google o envia. Este serviço configura as cenas como cenas que não podem ser desligadas, então ele normalmente não chega.
- O pedido do Google para voltar ao último canal (`returnChannel`) não é aceito: ele é respondido como falho.
- Um comando que os nós não aceitam é respondido na hora como falho, e o nó mostra um aviso com o nome dele.

Um exemplo, para "Alexa, set Bedroom Light to 80%":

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
