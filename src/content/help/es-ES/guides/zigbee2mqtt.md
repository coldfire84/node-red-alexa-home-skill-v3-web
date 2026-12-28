---
title: Zigbee2MQTT
summary: Usa Alexa y Google Home con los dispositivos Zigbee que gestionas con Zigbee2MQTT, mediante los nodos MQTT de Node-RED.
order: 2
source: 1
related: guides/mqtt-tasmota, guides/home-assistant, recipes/lights
---

[Zigbee2MQTT](https://www.zigbee2mqtt.io/) pone cada dispositivo Zigbee en el bróker MQTT de tu casa. Node-RED se conecta al mismo bróker, así que un flujo puede convertir una orden de voz en un mensaje de Zigbee2MQTT, y las actualizaciones del dispositivo en estado para las apps de Alexa y Google.

```note
Zigbee2MQTT y tus dispositivos solo hablan con tu propio bróker. Los nodos de Node-RED son la única parte que se conecta a este servicio.
```

## Qué necesitas {#need}

- Zigbee2MQTT en marcha y conectado a un bróker de tu red doméstica (consulta [Dispositivos MQTT y Tasmota](/help/guides/mqtt-tasmota) para configurar un bróker).
- Los nodos de este servicio en Node-RED: consulta [Instala los nodos de Node-RED](/help/start/install-nodes).
- Un dispositivo aquí para cada dispositivo Zigbee que quieras controlar, con el nombre que vas a decir. Esta guía usa una Luz/bombilla con Encendido y Brillo.

## Cómo funciona el flujo {#shape}

```diagram
voice | Tú hablas | «Alexa, pon [[device]] al 40 por ciento»
workflow | El nodo de tu dispositivo | Envía msg.command SetBrightness y msg.payload 40
gear | Una función | Crea un mensaje de Zigbee2MQTT
broker | mqtt out | Lo publica en `zigbee2mqtt/[[topic]]/set`
light-bulb | Zigbee2MQTT | Ajusta la luz e informa de su nuevo estado
```

La fila de abajo del flujo escucha en el topic propio de la luz. Cada vez que Zigbee2MQTT informa de la luz, también cuando alguien usa su interruptor, el flujo envía el nuevo estado al nodo de estado.

## Los nodos {#nodes}

- **alexa-smart-home-v3**: recibe las órdenes para tu dispositivo.
- **function** (Orden a Zigbee2MQTT): convierte cada orden en un mensaje JSON para el topic `zigbee2mqtt/[[topic]]/set`.
- **mqtt out**: lo publica en tu bróker.
- **mqtt in**: escucha en el topic de la luz, con la salida configurada como objeto JSON analizado.
- **function** (Estado desde Zigbee2MQTT): convierte el informe en `power` y `brightness`.
- **alexa-smart-home-v3-state**: envía ese estado a Alexa y Google.

## El flujo {#flow}

```flow zigbee2mqtt
```

## Impórtalo {#import}

1. Elige **Copiar flujo** y, en Node-RED, abre el menú principal y elige **Import**. Pega el flujo y elige **Import**.
2. Haz doble clic en cada nodo **alexa-smart-home-v3** (y en su nodo de estado), elige tu cuenta y tu dispositivo, y elige **Done**.
3. Elige tu bróker en los dos nodos MQTT. El flujo usa el topic [[topic]], creado a partir del nombre de tu dispositivo. Zigbee2MQTT usa en su lugar el friendly name del dispositivo. Si los dos nombres no coinciden, cambia el nombre en la primera función y en el nodo **mqtt in**.
4. Elige **Deploy**. Debajo del nodo del dispositivo ves **connected**.

## Pruébalo {#example}

Di «Alexa, pon [[device]] al 40 por ciento».

1. El nodo del dispositivo envía `msg.command` `SetBrightness` con `msg.payload` `40`.
2. La función envía esto al topic `zigbee2mqtt/[[topic]]/set`:

```json
{ "state": "ON", "brightness": 102 }
```

3. Zigbee2MQTT ajusta la luz y publica su estado en `zigbee2mqtt/[[topic]]`, por ejemplo `{ "state": "ON", "brightness": 102, "linkquality": 120 }`.
4. La segunda función envía `{ "power": "ON", "brightness": 40 }` al nodo de estado, y las apps de Alexa y Google muestran la luz encendida al 40 %.

```check
Abre la barra lateral de depuración y añade un nodo **debug** después del nodo **mqtt in**. Ahí aparece cada cambio de la luz. Si no llega nada, comprueba el friendly name y que los dos nodos MQTT usan el mismo bróker que Zigbee2MQTT.
```

## Otros dispositivos Zigbee {#other}

El mismo flujo sirve para enchufes, sensores y persianas si cambias las dos funciones. Zigbee2MQTT muestra las propiedades de cada dispositivo en su página de la interfaz web de Zigbee2MQTT, en **Exposes**. Consulta [mensajes de estado](/help/reference/state-messages) para ver los nombres que acepta el nodo de estado.
