---
title: Mensagens de estado
summary: Os nomes e valores de estado que o nó de estado aceita, e que interfaces mostram estado.
order: 2
source: 4
related: state/report-state, troubleshoot/wrong-state
---

Envie o estado para um nó **alexa-smart-home-v3-state** como `msg.payload.state`, com um ou mais destes nomes:

| Nome | Valor |
|---|---|
| `power` | `"ON"` ou `"OFF"` |
| `brightness` | um número inteiro, de 0 a 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | de 0 a 360, de 0 a 1, de 0 a 1 (envie os três) |
| `colorTemperature` | kelvin, um número inteiro de 1000 a 10000 |
| `percentage`, `percentageDelta` | um número inteiro de 0 a 100, uma alteração de -100 a 100 |
| `rangeValue`, `rangeValueDelta` | um número |
| `temperature` | um número, na escala do dispositivo |
| `humidity` | um número de 0 a 100, a humidade relativa (dispositivos com a interface Humidade) |
| `thermostatSetPoint`, `targetSetpointDelta` | de -100 a 100, um número |
| `thermostatMode` | `AUTO`, `COOL`, `ECO`, `EM_HEAT`, `HEAT` ou `OFF`, um dos modos do dispositivo |
| `lock` | `"LOCKED"` ou `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` ou `"NOT_DETECTED"` |
| `input` | uma entrada, como `HDMI1` |
| `volume`, `volumeDelta`, `mute` | um número inteiro de 0 a 100, uma alteração de -100 a 100, `"ON"` ou `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } } }
```

Uma mensagem criada pelo seu fluxo, sem `msg.command`, não precisa de `msg.acknowledge`: o nó de estado trata-a como confirmada. O nó de estado só usa `msg.payload`, e ainda `msg.command` e `msg.acknowledge` quando a mensagem vem de um nó de comandos. Ignora `msg.topic`.

O nó de estado verifica cada valor antes de o enviar. Um valor fora destas regras não é enviado, e o nó avisa com o que deve corrigir, por exemplo `brightness must be a whole number from 0 to 100; got 500`. Um nome que não está na lista também não é enviado. O `thermostatMode` `ON` é recusado: comunique antes o modo em que o termóstato está.

Os nomes terminados em Delta alteram o valor guardado, por isso o serviço precisa primeiro de um valor.

`percentage` é a interface Percentagem, como a velocidade de uma ventoinha. Não é a humidade: para isso, envie `humidity`. Para `humidity` é necessária a versão 0.6.0 dos nós do Node-RED.

## Que interfaces mostram estado {#support}

| Interface | Aplicação Alexa | Google Home |
|---|---|---|
| Energia, Brilho, Cor, Temperatura de cor, Fechadura, Intervalo, Termóstato, Sensor de contacto | Sim | Sim |
| Percentagem, Sensor de movimento, Sensor de temperatura | Sim | Não |
| Sensor de humidade | Sim | Só termóstatos |
| Entrada, Altifalante | Não | Sim |
| Canal, Reprodução, Cena, Altifalante (básico) | Não | Não |

O estado de Intervalo só chega ao Google em estores, ventoinhas e termóstatos. Num termóstato, o Google mostra também a temperatura da divisão se enviar `temperature`, e a humidade se enviar também `humidity`.
