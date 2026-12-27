---
title: Mensagens de estado
summary: Os nomes e valores de estado que o nó de estado aceita, e que interfaces mostram estado.
order: 2
source: 1
related: state/report-state, troubleshoot/wrong-state
---

Envie o estado para um nó **alexa-smart-home-v3-state** como `msg.payload.state`, com um ou mais destes nomes:

| Nome | Valor |
|---|---|
| `power` | `"ON"` ou `"OFF"` |
| `brightness` | de 0 a 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | de 0 a 360, de 0 a 1, de 0 a 1 (envie os três) |
| `colorTemperature` | kelvin |
| `percentage`, `percentageDelta` | de 0 a 100, de -100 a 100 |
| `rangeValue`, `rangeValueDelta` | um número |
| `temperature` | um número, na escala do dispositivo |
| `thermostatSetPoint`, `targetSetpointDelta` | um número |
| `thermostatMode` | um dos modos do dispositivo, em maiúsculas: `HEAT` |
| `lock` | `"LOCKED"` ou `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` ou `"NOT_DETECTED"` |
| `input` | uma entrada, como `HDMI1` |
| `volume`, `volumeDelta`, `mute` | um número, uma alteração, `"ON"` ou `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } }, "acknowledge": true }
```

Os nomes terminados em Delta alteram o valor guardado, por isso o serviço precisa primeiro de um valor.

## Que interfaces mostram estado {#support}

| Interface | Aplicação Alexa | Google Home |
|---|---|---|
| Energia, Brilho, Cor, Temperatura de cor, Fechadura, Intervalo, Termóstato | Sim | Sim |
| Percentagem, Sensor de contacto, Sensor de movimento, Sensor de temperatura | Sim | Não |
| Entrada, Altifalante | Não | Sim |
| Canal, Reprodução, Cena, Altifalante (básico) | Não | Não |

O estado de Intervalo só chega ao Google em estores, ventoinhas e termóstatos. Num termóstato, o Google mostra também a temperatura da divisão se enviar `temperature`.
