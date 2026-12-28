---
title: Mensajes de cada interfaz
summary: Qué contienen msg.command y msg.payload en cada orden.
order: 1
source: 1
related: reference/state-messages, devices/types
---

Cada mensaje de un nodo **alexa-smart-home-v3** tiene `msg.command` (la orden) y `msg.payload` (su valor), iguales para Alexa y Google siempre que los dos envíen esa orden. También tiene `msg.name` (el nombre del dispositivo) y `msg.acknowledge`.

Los mensajes de Alexa tienen además `msg.extraInfo`, que normalmente está vacío. Los de Google tienen `msg.params`, que contiene los parámetros propios de Google. Conserva `msg._messageId`, `msg._endpointId` y `msg._confId` si envías el mensaje a un nodo de respuesta.

| Interfaz | msg.command | msg.payload | Origen |
|---|---|---|---|
| Encendido | `TurnOn`, `TurnOff` | `"ON"`, `"OFF"` | Ambos |
| Brillo | `SetBrightness` | de 0 a 100 | Ambos |
| Brillo | `AdjustBrightness` | de -100 a 100 | Alexa |
| Color | `SetColor` | `{ hue: 0-360, saturation: 0-1, brightness: 0-1 }` | Ambos |
| Temperatura de color | `SetColorTemperature` | kelvin, por ejemplo 2700 | Ambos |
| Temperatura de color | `IncreaseColorTemperature`, `DecreaseColorTemperature` | lo mismo que msg.command | Alexa |
| Porcentaje | `SetPercentage`, `AdjustPercentage` | de 0 a 100, de -100 a 100 | Alexa |
| Rango | `SetRangeValue` | de 0 a 100 (persianas), de 0 a 10 (otros); ventiladores con Google de `"S1"` a `"S10"` | Ambos |
| Rango | `AdjustRangeValue` | un cambio, por ejemplo -10 | Alexa |
| Termostato | `SetTargetTemperature` | una temperatura | Ambos |
| Termostato | `AdjustTargetTemperature` | un cambio, por ejemplo 1 o -1 | Alexa |
| Termostato | `SetThermostatMode` | `AUTO`, `COOL`, `HEAT`, `ECO`, `OFF`, `ON` (Google) | Ambos |
| Cerradura | `Lock`, `Unlock` | lo mismo que msg.command | Ambos |
| Escena | `Activate` | `"ON"` | Ambos |
| Entrada | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Alexa |
| Canal | `ChangeChannel` | `"101"` o un nombre como `"BBC 1"` | Alexa |
| Reproducción | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | lo mismo que msg.command | Alexa |
| Altavoz | `SetVolume` | de 0 a 100 | Ambos |
| Altavoz, Altavoz (básico) | `AdjustVolume` | un cambio; pasos en Altavoz (básico) | Alexa |
| Altavoz | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Las órdenes de termostato de Alexa llevan también `msg.temperatureScale` (`CELSIUS` o `FAHRENHEIT`). Las órdenes de termostato de Google siempre van en grados Celsius.

Un ejemplo, para «Alexa, pon Bedroom Light al 80 %»:

```json
{
  "name": "Bedroom Light",
  "command": "SetBrightness",
  "payload": 80,
  "acknowledge": true,
  "extraInfo": {}
}
```
