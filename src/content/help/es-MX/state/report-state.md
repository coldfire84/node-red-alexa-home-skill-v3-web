---
title: Mostrar el estado en las apps de Alexa y Google
summary: Haz que las apps muestren si una luz está encendida y que los sensores inicien rutinas de Alexa.
order: 1
source: 1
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
2. **Cuando el dispositivo cambia por sí solo** (su propio botón, un temporizador, otra app): envía el nuevo estado desde tu propio nodo function. Es una actualización fuera de banda:

```js
return { payload: { state: { power: msg.payload } }, acknowledge: true };
```

La [receta de contactos](/help/recipes/plugs) muestra las dos. Usa un nodo de estado por dispositivo, para el mismo dispositivo que su nodo de órdenes.

## Lo que el nodo de estado no puede convertir {#limits}

- Los cambios relativos (“sube”, “más cálida”, “sube la temperatura”) no se convierten en estado: calcula el nuevo valor en tu flujo y envíalo.
- Las escenas, los cambios de canal y la reproducción no tienen estado: no los conectes al nodo de estado.
- Google envía la velocidad de los ventiladores como `"S1"` a `"S10"`: conviértela antes en un número.
- No copies `msg.command` en tus propios mensajes de estado.

## Cuándo se actualizan las apps {#when}

Las luces, los contactos, las cerraduras, los termostatos, los ventiladores, las persianas y (solo en Alexa) los sensores de contacto y de movimiento se actualizan en Alexa y Google al momento. Los demás tipos de dispositivo muestran el estado guardado cuando la app lo pide, por ejemplo al abrir el dispositivo. Una actualización idéntica a la anterior se descarta, y las actualizaciones enviadas con menos de un segundo de diferencia pueden combinarse.

No todas las interfaces tienen estado: consulta los [mensajes de estado](/help/reference/state-messages).
