---
title: Alexa dice que el dispositivo no responde
summary: Comprobaciones en orden, para un dispositivo o para todos.
order: 1
source: 3
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

Primero, acota el problema.

- **¿Han dejado de funcionar todos los dispositivos?** Empieza por las comprobaciones 1 a 3, para la cuenta y la conexión de Node-RED.
- **¿Solo uno?** Empieza por las comprobaciones 4 a 6, para el flujo de ese dispositivo.
- **¿No ha funcionado nunca?** Repasa de nuevo [Primeros pasos](/help/start), paso a paso.

## 1. Comprueba que el nodo está conectado {#connected}

En Node-RED, mira debajo de cualquier nodo **alexa-smart-home-v3**. Debe decir **connected** con un punto verde. Si no, consulta [El nodo dice disconnected](/help/troubleshoot/node-disconnected).

## 2. Comprueba que la orden llega a Node-RED {#debug}

Añade un nodo **debug** después del nodo **alexa-smart-home-v3** del dispositivo, configúralo para mostrar el mensaje completo y haz deploy. Repite la orden de voz y mira la barra lateral de depuración.

- Si llega un mensaje, el servicio y el nodo funcionan. Pasa a la comprobación 4.
- Si no llega ningún mensaje, pasa a la comprobación 3.

## 3. Comprueba que la cuenta está vinculada {#linked}

Abre la app de Alexa o de Google Home y comprueba que la skill o el servicio siguen vinculados. Si cambiaste la contraseña o quitaste las conexiones, vuelve a vincular: [Conecta Alexa](/help/start/connect-alexa) o [Conecta Google Home](/help/start/connect-google).

## 4. Comprueba que el nodo confirma la orden {#acknowledge}

Con **Auto Acknowledge** desactivado, tu flujo debe responder en menos de 2 segundos o Alexa dice que el dispositivo no responde. Vuelve a activarlo, o consulta [confirmar órdenes](/help/state/acknowledge).

## 5. Comprueba el ajuste Informar del estado {#report-state}

Si **Informar del estado** está activado pero tu flujo nunca envía estado, Alexa puede mostrar el dispositivo como que no responde. Envía el estado o desactiva Informar del estado. Consulta [informar del estado](/help/state/report-state).

## 6. Comprueba el nombre del dispositivo {#renamed}

Alexa usa el nombre nuevo unos segundos después de guardar. Comprueba que el nombre que dices coincide con el de **Mis dispositivos** y actualiza las rutinas que usaban el anterior.

## Si sigue sin funcionar {#still}

Comprueba si has llegado a un [límite](/help/troubleshoot/limits) y, después, consulta [pedir ayuda](/help/troubleshoot/asking-for-help).
