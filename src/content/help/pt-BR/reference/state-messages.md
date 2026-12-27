---
title: "Mensagens de estado"
summary: Os nomes e valores de estado que o nó de estado aceita, e quais interfaces mostram estado.
order: 2
source: 1
related: state/report-state, troubleshoot/wrong-state
---

Envie o estado a um nó **alexa-smart-home-v3-state** como `msg.payload.state`, com um ou mais destes nomes:

| Nome | Valor |
|---|---|
| `power` | `"ON"` ou `"OFF"` |
| `brightness` | 0 a 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | 0 a 360, 0 a 1, 0 a 1 (envie os três) |
| `colorTemperature` | kelvin |
| `percentage`, `percentageDelta` | 0 a 100, -100 a 100 |
| `rangeValue`, `rangeValueDelta` | um número |
| `temperature` | um número, na escala do dispositivo |
| `thermostatSetPoint`, `targetSetpointDelta` | um número |
| `thermostatMode` | um dos modos do dispositivo, em maiúsculas: `HEAT` |
| `lock` | `"LOCKED"` ou `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` ou `"NOT_DETECTED"` |
| `input` | uma entrada, como `HDMI1` |
| `volume`, `volumeDelta`, `mute` | um número, uma variação, `"ON"` ou `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } }, "acknowledge": true }
```

Os nomes terminados em Delta alteram o valor guardado, então o serviço precisa de um valor antes.

## Quais interfaces mostram estado {#support}

| Interface | App Alexa | Google Home |
|---|---|---|
| Energia, Brilho, Cor, Temperatura de cor, Fechadura, Intervalo, Termostato | Sim | Sim |
| Porcentagem, Sensor de contato, Sensor de movimento, Sensor de temperatura | Sim | Não |
| Entrada, Alto-falante | Não | Sim |
| Canal, Reprodução, Cena, Alto-falante (básico) | Não | Não |

O estado de Intervalo só chega ao Google para persianas, ventiladores e termostatos. Em um termostato, o Google também mostra a temperatura do cômodo se você enviar `temperature`.
