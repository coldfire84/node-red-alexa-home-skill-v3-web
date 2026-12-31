---
title: Las órdenes son lentas o fallan
summary: Qué muestra la sección Actividad de Mi cuenta y qué cambiar.
order: 8
source: 2
contexts: troubleshoot
related: troubleshoot/not-responding, troubleshoot/node-disconnected, state/acknowledge
---

**Mi cuenta** tiene una sección **Actividad** con tus últimas 20 órdenes y en qué se va el tiempo de una orden media. Las órdenes deberían responderse en menos de 1 segundo. Alexa deja de esperar a los 1,5 segundos aproximadamente y Google Home a los 2 segundos, así que una respuesta lenta y una fallida suelen tener la misma causa.

## En qué se va el tiempo {#parts}

Una orden pasa por tres partes:

- **Retransmisión de Alexa:** la skill de Alexa pasa la orden a este servicio. Es una estimación, y Google Home no tiene retransmisión.
- **Este servicio:** pasa la orden a Node-RED y devuelve la respuesta.
- **Tu Node-RED y el dispositivo:** desde que la orden sale de este servicio hasta la respuesta de tu flujo. Tu conexión a internet, tu flujo y el dispositivo forman parte de esta parte.

## Cuando la mayor parte del tiempo se va en Node-RED {#node-red}

Es el caso más habitual.

1. **Auto Acknowledge:** si está activado, el nodo responde en cuanto llega la orden. Si está desactivado, la respuesta espera a tu flujo. Consulta [confirmar órdenes](/help/state/acknowledge).
2. **Pasos lentos en el flujo:** un flujo que espera al dispositivo, o que llama a otro servicio, antes de responder añade ese tiempo a cada orden. Responde primero y haz después la parte lenta.
3. **Conexión:** Node-RED con una conexión saturada o poco fiable, o en una computadora que entra en suspensión, responde tarde. Una Raspberry Pi por wifi con el ahorro de energía activado es un ejemplo habitual.

## Resultados de la lista {#results}

- **Sin respuesta a tiempo:** el nodo no respondió antes de que Alexa o Google Home dejaran de esperar. Comprueba que el nodo dice connected y que tu flujo responde.
- **Respuesta tardía:** llegó una respuesta después de que Alexa dejara de esperar. Alexa ya había dicho que el dispositivo no responde.
- **Node-RED sin conexión:** Node-RED no estaba conectado cuando llegó la orden, así que el servicio respondió de inmediato. Consulta [El nodo dice disconnected](/help/troubleshoot/node-disconnected).
- **Ningún bridge tiene este dispositivo:** Node-RED está en línea, pero ninguno de tus bridges tiene un nodo para este dispositivo, así que el servicio respondió de inmediato. Agrega un nodo para él en Node-RED o elimina el dispositivo en Mis dispositivos.
- **Node-RED no responde:** varias órdenes seguidas no tuvieron respuesta, así que el servicio responde de inmediato durante unos minutos. Vuelve a intentarlo una vez por minuto.
- **Dispositivo no encontrado:** Alexa o Google Home pidieron un dispositivo que ya no está en Mis dispositivos. El servicio les dice que se eliminó. Si Alexa todavía lo muestra, pídele a Alexa que busque dispositivos.
- **Error de Node-RED:** tu flujo respondió que la orden falló.

## Cuánto tiempo se conserva {#history}

Los recuentos diarios se conservan 30 días. Las últimas 20 órdenes se guardan solo en memoria y se borran cuando el servicio se reinicia. Consulta la [política de privacidad](/privacy#account-history).
