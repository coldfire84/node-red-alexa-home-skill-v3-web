---
title: La app muestra un estado incorrecto
summary: Cuando la app de Alexa o de Google muestra apagada una luz encendida, o una temperatura antigua.
order: 3
source: 1
related: state/report-state, reference/state-messages
---

Las apps muestran el último estado que informó tu flujo. Si es incorrecto, el flujo no está informando de un cambio.

1. **¿Está activado Informar del estado** en el dispositivo? Consulta [informar del estado](/help/state/report-state).
2. **¿Recibe el cambio el nodo de estado?** Agrega un nodo debug antes del nodo de estado. Los cambios hechos en el propio dispositivo (su botón, un temporizador) necesitan una actualización fuera de banda desde tu flujo.
3. **¿Tiene el mensaje el formato correcto?** Debe ser `msg.payload.state` con los nombres y valores correctos. Consulta los [mensajes de estado](/help/reference/state-messages). Busca avisos en la barra lateral de depuración de Node-RED.
4. **¿Es `msg.acknowledge` true?** Con Auto Acknowledge desactivado, las órdenes llegan con `false` y su estado no se informa.
5. **Cambios relativos:** “sube” o “sube la temperatura” no se convierten en estado. Informa en su lugar del valor resultante.
6. **El mismo valor dos veces:** una actualización idéntica a la anterior se descarta, así que pueden perderse pequeños cambios repetidos. Informa del resultado (`volume: 40`), no de un cambio (`volumeDelta: 5`).
