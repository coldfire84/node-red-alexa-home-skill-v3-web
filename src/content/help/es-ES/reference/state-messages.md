---
title: Mensajes de estado
summary: Los nombres y valores de estado que acepta el nodo de estado, y qué interfaces muestran estado.
order: 2
source: 4
related: state/report-state, troubleshoot/wrong-state
---

Envía el estado a un nodo **alexa-smart-home-v3-state** como `msg.payload.state`, con uno o varios de estos nombres:

| Nombre | Valor |
|---|---|
| `power` | `"ON"` o `"OFF"` |
| `brightness` | un número entero, de 0 a 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | de 0 a 360, de 0 a 1, de 0 a 1 (envía los tres) |
| `colorTemperature` | kelvin, un número entero de 1000 a 10000 |
| `percentage`, `percentageDelta` | un número entero de 0 a 100, un cambio de -100 a 100 |
| `rangeValue`, `rangeValueDelta` | un número |
| `temperature` | un número, en la escala del dispositivo |
| `humidity` | un número de 0 a 100, la humedad relativa (dispositivos con la interfaz Humedad) |
| `thermostatSetPoint`, `targetSetpointDelta` | de -100 a 100, un número |
| `thermostatMode` | `AUTO`, `COOL`, `ECO`, `EM_HEAT`, `HEAT` u `OFF`, uno de los modos del dispositivo |
| `lock` | `"LOCKED"` o `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` o `"NOT_DETECTED"` |
| `input` | una entrada, como `HDMI1` |
| `volume`, `volumeDelta`, `mute` | un número entero de 0 a 100, un cambio de -100 a 100, `"ON"` o `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } } }
```

Un mensaje que construye tu flujo, sin `msg.command`, no necesita `msg.acknowledge`: el nodo de estado lo trata como confirmado. El nodo de estado solo usa `msg.payload`, más `msg.command` y `msg.acknowledge` cuando el mensaje viene de un nodo de órdenes. Ignora `msg.topic`.

El nodo de estado comprueba cada valor antes de enviarlo. Un valor que no cumple estas reglas no se envía, y el nodo avisa de lo que hay que corregir, por ejemplo `brightness must be a whole number from 0 to 100; got 500`. Un nombre que no está en la lista tampoco se envía. `thermostatMode` `ON` se rechaza: informa en su lugar del modo en que está el termostato.

Los nombres que terminan en Delta cambian el valor guardado, así que el servicio necesita antes un valor.

`percentage` es la interfaz Porcentaje, como la velocidad de un ventilador. No es la humedad: para eso, envía `humidity`. Para `humidity` se necesita la versión 0.6.0 de los nodos de Node-RED.

## Qué interfaces muestran estado {#support}

| Interfaz | App de Alexa | Google Home |
|---|---|---|
| Encendido, Brillo, Color, Temperatura de color, Cerradura, Rango, Termostato, Sensor de contacto | Sí | Sí |
| Porcentaje, Sensor de movimiento, Sensor de temperatura | Sí | No |
| Sensor de humedad | Sí | Solo termostatos |
| Entrada, Altavoz | No | Sí |
| Canal, Reproducción, Escena, Altavoz (básico) | No | No |

El estado de Rango llega a Google solo en persianas, ventiladores y termostatos. En un termostato, Google muestra también la temperatura de la habitación si envías `temperature`, y la humedad si envías además `humidity`.
