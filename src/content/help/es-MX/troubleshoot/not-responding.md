---
title: Alexa dice que el dispositivo no responde
summary: Comprobaciones en orden, para un dispositivo o para todos.
order: 1
source: 4
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

Primero, acota el problema.

- **¿Dejaron de funcionar todos los dispositivos?** Empieza por las comprobaciones 1 a 3, para la cuenta y la conexión de Node-RED.
- **¿Solo uno?** Empieza por las comprobaciones 4 a 7, para el flujo de ese dispositivo.
- **¿No funcionó nunca?** Repasa de nuevo [Primeros pasos](/help/start), paso a paso.

## 1. Verifica que el nodo esté conectado {#connected}

En Node-RED, mira debajo de cualquier nodo **alexa-smart-home-v3**. Debe decir **connected** con un punto verde. Si no, consulta [El nodo dice disconnected](/help/troubleshoot/node-disconnected).

## 2. Verifica que la orden llegue a Node-RED {#debug}

Agrega un nodo **debug** después del nodo **alexa-smart-home-v3** del dispositivo, configúralo para mostrar el mensaje completo y haz deploy. Repite la orden de voz y mira la barra lateral de depuración.

- Si llega un mensaje, el servicio y el nodo funcionan. Pasa a la comprobación 4.
- Si no llega ningún mensaje, pasa a la comprobación 3.

## 3. Verifica que la cuenta esté vinculada {#linked}

Abre la app de Alexa o de Google Home y comprueba que la skill o el servicio siguen vinculados. Si cambiaste la contraseña o quitaste las conexiones, vuelve a vincular: [Conecta Alexa](/help/start/connect-alexa) o [Conecta Google Home](/help/start/connect-google).

## 4. Verifica que el nodo confirme la orden {#acknowledge}

Con **Auto Acknowledge** desactivado, tu flujo debe responder en menos de 1 segundo. Alexa deja de esperar a los 1,5 segundos aproximadamente y Google a los 2 segundos, y entonces dicen que el dispositivo no responde. Vuelve a activarlo, o consulta [confirmar órdenes](/help/state/acknowledge).

## 5. Verifica la opción Informar del estado {#report-state}

Si **Informar del estado** está activado pero tu flujo nunca envía estado, Alexa puede mostrar el dispositivo como que no responde. Envía el estado o desactiva Informar del estado. Consulta [informar del estado](/help/state/report-state).

## 6. Verifica el nombre del dispositivo {#renamed}

Alexa usa el nombre nuevo unos segundos después de guardar. Comprueba que el nombre que dices coincide con el de **Mis dispositivos** y actualiza las rutinas que usaban el anterior.

## 7. Verifica tu propio broker MQTT {#local-broker}

Si tus dispositivos usan MQTT, el broker de tu red doméstica (Mosquitto, por ejemplo) debe estar en marcha. Si no funciona, la orden llega a Node-RED pero no al dispositivo. Mira debajo de tus nodos **mqtt in** y **mqtt out**: dicen **connected** mientras el broker está en marcha.

## Si sigue sin funcionar {#still}

Lee el registro de Node-RED. Los nodos escriben ahí lo que hacen, con avisos que dicen qué falló. Está en la terminal donde se ejecuta Node-RED o, con Docker, ejecuta `docker logs -f` con el nombre de tu contenedor de Node-RED.

Comprueba si llegaste a un [límite](/help/troubleshoot/limits) y, después, consulta [pedir ayuda](/help/troubleshoot/asking-for-help).
