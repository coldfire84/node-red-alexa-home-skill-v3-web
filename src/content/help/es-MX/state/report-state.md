---
title: Mostrar el estado en las apps de Alexa y Google
summary: Haz que las apps muestren si una luz está encendida y que los sensores inicien rutinas de Alexa.
order: 1
source: 2
contexts: report-state
related: state/acknowledge, reference/state-messages, troubleshoot/wrong-state
---

El informe de estado permite que las apps de Alexa y Google Home muestren el estado de tus dispositivos, por ejemplo si una luz está encendida o qué temperatura hace en la habitación, y que las rutinas de Alexa se inicien a partir de sensores. Es opcional: las órdenes de voz funcionan sin él.

## Activa Informar del estado {#turn-on}

1. En **Mis dispositivos**, elige **Editar** en el dispositivo.
2. En **Informe de estado**, activa **Informar del estado** y elige **Guardar**.

```warning
Desactiva Informar del estado en cualquier dispositivo del que no envíes estado. Si no, Alexa pide un estado que nunca cambia y puede mostrar el dispositivo como que no responde.
```

## Envía el estado desde tu flujo {#send}

Agrega un nodo **alexa-smart-home-v3-state** para el dispositivo y envíale mensajes. Hay dos maneras, y la mayoría de los flujos usan las dos:

1. **Después de una orden:** conecta el nodo **alexa-smart-home-v3** directamente al nodo de estado. El nodo de estado convierte la orden en estado por ti, por ejemplo `TurnOn` en `power: "ON"`.
2. **Cuando el dispositivo cambia por sí solo** (su propio botón, un temporizador, otra app): envía el nuevo estado desde tu propio nodo function. Es una actualización fuera de banda. No tiene `msg.command`, así que no necesita `msg.acknowledge`:

```js
return { payload: { state: { power: msg.payload } } };
```

La [receta de contactos](/help/recipes/plugs) muestra las dos. Usa un nodo de estado por dispositivo, para el mismo dispositivo que su nodo de órdenes.

## Qué hace el nodo de estado con las órdenes {#limits}

- Los cambios relativos (“sube”, “más cálida”, “sube la temperatura”) se suman al último estado del que informó el nodo, sin salirse del rango. Para “más cálida” y “más fría” supone un cambio de 500 kelvin: si tu flujo cambia la luz en otra cantidad, informa del valor real.
- Después de iniciar Node-RED, o cuando un deploy reinicia los nodos, el nodo todavía no conoce el valor actual. Hasta entonces no informa de nada para el brillo y la temperatura de color, y envía el cambio para el porcentaje, el rango, el volumen y la temperatura objetivo. Envía una vez el estado del dispositivo para fijarlo.
- Google envía la velocidad de los ventiladores como `"S1"` a `"S10"`. El nodo de estado la informa como `rangeValue` de 1 a 10. En el estado que construye tu flujo, usa el número.
- Las escenas, los cambios de canal y la reproducción no tienen estado. El nodo de estado los ignora.
- El modo de termostato `ON` de Google no es un estado que el nodo acepte: consulta [termostatos](/help/recipes/thermostats#on).
- No copies `msg.command` en tus propios mensajes de estado.

## Cuándo se actualizan las apps {#when}

Las luces, los contactos, las cerraduras, los termostatos, los ventiladores, las persianas y (solo en Alexa) los sensores de contacto y de movimiento se actualizan en Alexa y Google al momento. Los demás tipos de dispositivo muestran el estado guardado cuando la app lo pide, por ejemplo al abrir el dispositivo.

La primera actualización de un dispositivo se envía al momento. Las actualizaciones del medio segundo siguiente se combinan y se envían juntas: un valor posterior sustituye a uno anterior, y los cambios (los nombres que terminan en Delta) se suman. Una repetición del último estado que envió tu flujo se descarta, salvo los cambios. El servicio también descarta una actualización que coincide con el estado que ya tiene.

No todas las interfaces tienen estado: consulta los [mensajes de estado](/help/reference/state-messages).
