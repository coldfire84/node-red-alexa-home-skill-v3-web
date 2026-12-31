---
title: Ajustes de los nodos
summary: Los ajustes de los nodos de cuenta, de órdenes, de estado y de respuesta.
order: 3
source: 2
related: start/install-nodes, state/acknowledge
---

El paquete `node-red-contrib-alexa-smart-home` añade cuatro nodos. Esta página describe la versión 0.5.0, que necesita Node-RED 4.1 o posterior y Node.js 22.9 o posterior. El cuadro de edición de cada nodo muestra la versión abajo.

| Nodo | Qué hace | Ajustes |
|---|---|---|
| Cuenta (configuración) | Inicia sesión en el servicio | Username, Password, MQTT Hostname y Web API Hostname (déjalos como están) |
| alexa-smart-home-v3 | Pasa a tu flujo cada orden para un dispositivo | Account, Device, Auto Acknowledge, Topic (se copia en `msg.topic`) |
| alexa-smart-home-v3-state | Informa del estado de un dispositivo | Account, Device |
| alexa-smart-home-v3-resp | Responde a una orden cuando Auto Acknowledge está desactivado | ninguno |

- Añade tu cuenta una sola vez y úsala en todos los flujos.
- En los ajustes de la cuenta, **Check account** prueba el usuario y la contraseña antes de hacer deploy. Muestra cuántos dispositivos tiene la cuenta, o por qué falló el inicio de sesión.
- Usa un nodo de órdenes y un nodo de estado por dispositivo.
- La lista **Device** se carga cuando eliges la cuenta. Después de añadir un dispositivo en este sitio, usa el botón de actualizar junto a la lista para verlo.
- Cada nodo muestra debajo **connected** o **disconnected**.

La versión 0.5.0 no tiene el ajuste Context Store ni un ajuste para enviar el estado solo de los dispositivos de una lista. Los nodos guardan en memoria el último estado de cada dispositivo y solo envían el estado de los dispositivos de tu cuenta. Los flujos hechos con versiones anteriores siguen funcionando.
