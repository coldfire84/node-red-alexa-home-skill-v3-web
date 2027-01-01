---
title: Mensajes de cada interfaz
summary: Qué contienen msg.command y msg.payload en cada orden.
order: 1
source: 6
related: reference/state-messages, devices/types
---

Cada mensaje de un nodo **alexa-smart-home-v3** tiene `msg.command` (la orden) y `msg.payload` (su valor), iguales para Alexa y Google siempre que los dos envíen esa orden. También tiene `msg.name` (el nombre del dispositivo), `msg.topic` (la opción Topic del nodo, vacía salvo que pongas uno) y `msg.acknowledge`.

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
| Escena | `Deactivate` | `"OFF"` | Ambos |
| Entrada | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Ambos |
| Canal | `ChangeChannel` | `"101"` o un nombre como `"BBC 1"` | Ambos |
| Canal | `SkipChannels` | cuántos canales moverse, por ejemplo 1 o -1 | Ambos |
| Reproducción | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | lo mismo que msg.command | Ambos |
| Bocina | `SetVolume` | de 0 a 100 | Ambos |
| Bocina | `AdjustVolume` | un cambio, por ejemplo 10 o -10; desde Google, un número de pasos | Ambos |
| Bocina (básica) | `AdjustVolume` | un número de pasos, por ejemplo 10 o -10 | Alexa |
| Bocina | `SetMute` | `"ON"`, `"OFF"` | Ambos |
| Bocina (básica) | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Las temperaturas del termostato llegan en la escala propia del dispositivo, desde ambos, y las órdenes llevan también `msg.temperatureScale`: `CELSIUS` o `FAHRENHEIT`. Una petición en la otra escala se convierte primero. Un termostato en Fahrenheit que se usa con Google necesita la versión 0.6.0 de los nodos de Node-RED para tener la etiqueta correcta.

- `ON` llega solo desde Google. Pide al termostato que vuelva al modo que tenía antes de apagarse. El nodo de estado no acepta `ON` como estado: vuelve a poner tu calefacción en su último modo e informa de ese modo, por ejemplo `HEAT`. Consulta [termostatos](/help/recipes/thermostats#on).
- Google envía Reproducción como `Play`, `Pause`, `Stop`, `Next` y `Previous`.
- Google cambia de canal por número. Alexa también da el nombre del canal.
- Los nodos pasan `Deactivate` cuando Alexa o Google lo envían. Este servicio configura las escenas como escenas que no se pueden desactivar, así que normalmente no llega.
- La petición de Google para volver al canal anterior (`returnChannel`) no se admite: se responde como fallida.
- Una orden que los nodos no admiten se responde al momento como fallida, y el nodo muestra un aviso con su nombre.

Un ejemplo, para “Alexa, pon Bedroom Light al 80%”:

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
