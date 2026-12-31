---
title: Confirmar órdenes
summary: Indica a Alexa y Google si una orden ha funcionado, en lugar de darlo por hecho.
order: 2
source: 2
related: state/report-state, reference/node-settings
---

Cada nodo **alexa-smart-home-v3** tiene **Auto Acknowledge** activado al añadirlo. El nodo indica entonces a Alexa o Google, al momento, que la orden ha funcionado. Es lo adecuado en casi todos los flujos.

## Comprobar primero {#manual}

Si quieres comprobar que el dispositivo ha hecho de verdad lo que se le pidió (una puerta de garaje, por ejemplo), desactiva **Auto Acknowledge** y responde tú:

1. Pasa el mensaje del nodo **alexa-smart-home-v3** por tus propios nodos. Conserva el mensaje original: sus campos ocultos (`msg._messageId`, `msg._endpointId`, `msg._confId`) identifican la orden.
2. Pon `msg.acknowledge` en `true` si ha funcionado y en `false` si no.
3. Envíalo a un nodo **alexa-smart-home-v3-resp**.

```warning
Responde en menos de 1 segundo desde la orden. Alexa deja de esperar a los 1,5 segundos aproximadamente y Google a los 2 segundos, y entonces dicen que el dispositivo no responde. Un nodo de respuesta que recibe una respuesta tardía muestra un aviso en Node-RED.
```

Con Auto Acknowledge desactivado, los mensajes llegan con `msg.acknowledge` en `false`. Ponlo en `true` también antes de que lleguen a un nodo de estado, o su estado no se informa.
