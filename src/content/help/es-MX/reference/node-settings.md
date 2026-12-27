---
title: Configuración de los nodos
summary: La configuración de los nodos de cuenta, de órdenes, de estado y de respuesta.
order: 3
source: 1
related: start/install-nodes, state/acknowledge
---

El paquete `node-red-contrib-alexa-smart-home` agrega cuatro nodos. Esta página describe la versión 0.4.68.

| Nodo | Qué hace | Configuración |
|---|---|---|
| Cuenta (configuración) | Inicia sesión en el servicio | Username, Password, MQTT Hostname y Web API Hostname (déjalos como están), Context Store (un almacén en memoria) |
| alexa-smart-home-v3 | Pasa a tu flujo cada orden para un dispositivo | Account, Device, Auto Acknowledge |
| alexa-smart-home-v3-state | Informa del estado de un dispositivo | Account, Device |
| alexa-smart-home-v3-resp | Responde a una orden cuando Auto Acknowledge está desactivado | ninguno |

- Agrega tu cuenta una sola vez y úsala en todos los flujos.
- Usa un nodo de órdenes y un nodo de estado por dispositivo.
- Después de agregar un dispositivo en este sitio, usa el botón de actualizar junto a la lista **Device** para verlo.
- Cada nodo muestra debajo **connected** o **disconnected**.
