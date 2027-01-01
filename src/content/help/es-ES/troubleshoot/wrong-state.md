---
title: La app muestra un estado incorrecto
summary: Cuando la app de Alexa o de Google muestra apagada una luz encendida, o una temperatura antigua.
order: 3
source: 3
related: state/report-state, reference/state-messages
---

Las apps muestran el último estado que informó tu flujo. Si es incorrecto, el flujo no está informando de un cambio.

1. **¿Está activado Informar del estado** en el dispositivo? Consulta [informar del estado](/help/state/report-state).
2. **¿Recibe el cambio el nodo de estado?** Añade un nodo debug antes del nodo de estado. Los cambios hechos en el propio dispositivo (su botón, un temporizador) necesitan una actualización fuera de banda desde tu flujo.
3. **¿Tiene el mensaje el formato correcto?** Debe ser `msg.payload.state` con los nombres y valores correctos. Consulta los [mensajes de estado](/help/reference/state-messages). Busca avisos en la barra lateral de depuración de Node-RED: el nodo de estado dice qué hay que corregir, por ejemplo `brightness must be a whole number from 0 to 100; got 500`.
4. **¿Es `msg.acknowledge` true?** Con Auto Acknowledge desactivado, las órdenes llegan con `false` y su estado no se informa.
5. **Cambios relativos:** para «sube» o «sube la temperatura», el nodo de estado suma el cambio al último estado del que informó. La versión 0.6.0 de los nodos de Node-RED conserva ese estado cuando haces un deploy, y después de arrancar Node-RED usa el último estado que tiene el servicio, una vez que tiene la lista de dispositivos. Las versiones anteriores no conocen el estado después de un arranque o de un deploy. Envía una vez desde tu flujo el estado real del dispositivo, y también después de cualquier cambio hecho en el propio dispositivo.
6. **El mismo valor dos veces:** una repetición del último estado que envió tu flujo se descarta, y las actualizaciones con menos de medio segundo de diferencia se combinan. Siempre que puedas, informa del resultado (`volume: 40`) en lugar de un cambio (`volumeDelta: 5`), para que la app muestre el valor real.
