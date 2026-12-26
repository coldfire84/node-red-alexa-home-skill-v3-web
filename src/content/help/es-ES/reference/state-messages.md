---
title: Mensajes de estado
summary: Los nombres y valores de estado que acepta el nodo de estado, y qué interfaces muestran estado.
order: 2
source: 1
related: state/report-state, troubleshoot/wrong-state
---

Envía el estado a un nodo **alexa-smart-home-v3-state** como `msg.payload.state`, con uno o varios de estos nombres:

| Nombre | Valor |
|---|---|
| `power` | `"ON"` o `"OFF"` |
| `brightness` | de 0 a 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | de 0 a 360, de 0 a 1, de 0 a 1 (envía los tres) |
| `colorTemperature` | kelvin |
| `percentage`, `percentageDelta` | de 0 a 100, de -100 a 100 |
| `rangeValue`, `rangeValueDelta` | un número |
| `temperature` | un número, en la escala del dispositivo |
| `thermostatSetPoint`, `targetSetpointDelta` | un número |
| `thermostatMode` | uno de los modos del dispositivo, en mayúsculas: `HEAT` |
| `lock` | `"LOCKED"` o `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` o `"NOT_DETECTED"` |
| `input` | una entrada, como `HDMI1` |
| `volume`, `volumeDelta`, `mute` | un número, un cambio, `"ON"` o `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } }, "acknowledge": true }
```

Los nombres que terminan en Delta cambian el valor guardado, así que el servicio necesita antes un valor.

## Qué interfaces muestran estado {#support}

| Interfaz | App de Alexa | Google Home |
|---|---|---|
| Encendido, Brillo, Color, Temperatura de color, Cerradura, Rango, Termostato | Sí | Sí |
| Porcentaje, Sensor de contacto, Sensor de movimiento, Sensor de temperatura | Sí | No |
| Entrada, Altavoz | No | Sí |
| Canal, Reproducción, Escena, Altavoz (básico) | No | No |

El estado de Rango llega a Google solo en persianas, ventiladores y termostatos. En un termostato, Google muestra también la temperatura de la habitación si envías `temperature`.
