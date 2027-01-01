---
title: "Mensagens de estado"
summary: Os nomes e valores de estado que o nó de estado aceita, e quais interfaces mostram estado.
order: 2
source: 4
related: state/report-state, troubleshoot/wrong-state
---

Envie o estado a um nó **alexa-smart-home-v3-state** como `msg.payload.state`, com um ou mais destes nomes:

| Nome | Valor |
|---|---|
| `power` | `"ON"` ou `"OFF"` |
| `brightness` | um número inteiro, de 0 a 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | 0 a 360, 0 a 1, 0 a 1 (envie os três) |
| `colorTemperature` | kelvin, um número inteiro de 1000 a 10000 |
| `percentage`, `percentageDelta` | um número inteiro de 0 a 100, uma variação de -100 a 100 |
| `rangeValue`, `rangeValueDelta` | um número |
| `temperature` | um número, na escala do dispositivo |
| `humidity` | um número de 0 a 100, a umidade relativa (dispositivos com a interface Umidade) |
| `thermostatSetPoint`, `targetSetpointDelta` | -100 a 100, um número |
| `thermostatMode` | `AUTO`, `COOL`, `ECO`, `EM_HEAT`, `HEAT` ou `OFF`, um dos modos do dispositivo |
| `lock` | `"LOCKED"` ou `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` ou `"NOT_DETECTED"` |
| `input` | uma entrada, como `HDMI1` |
| `volume`, `volumeDelta`, `mute` | um número inteiro de 0 a 100, uma variação de -100 a 100, `"ON"` ou `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } } }
```

Uma mensagem que o seu fluxo monta, sem `msg.command`, não precisa de `msg.acknowledge`: o nó de estado a trata como confirmada. O nó de estado usa só `msg.payload`, mais `msg.command` e `msg.acknowledge` quando a mensagem vem de um nó de comando. Ele ignora `msg.topic`.

O nó de estado verifica cada valor antes de enviá-lo. Um valor fora destas regras não é enviado, e o nó avisa o que corrigir, por exemplo `brightness must be a whole number from 0 to 100; got 500`. Um nome que não está na lista também não é enviado. `thermostatMode` `ON` é recusado: informe o modo em que o termostato está.

Os nomes terminados em Delta alteram o valor guardado, então o serviço precisa de um valor antes.

`percentage` é a interface Porcentagem, como a velocidade de um ventilador. Não é umidade: para ela, envie `humidity`. Para `humidity`, é preciso a versão 0.6.0 dos nós do Node-RED.

## Quais interfaces mostram estado {#support}

| Interface | App Alexa | Google Home |
|---|---|---|
| Energia, Brilho, Cor, Temperatura de cor, Fechadura, Intervalo, Termostato, Sensor de contato | Sim | Sim |
| Porcentagem, Sensor de movimento, Sensor de temperatura | Sim | Não |
| Sensor de umidade | Sim | Só termostatos |
| Entrada, Alto-falante | Não | Sim |
| Canal, Reprodução, Cena, Alto-falante (básico) | Não | Não |

O estado de Intervalo só chega ao Google para persianas, ventiladores e termostatos. Em um termostato, o Google também mostra a temperatura do cômodo se você enviar `temperature`, e a umidade se você enviar também `humidity`.
