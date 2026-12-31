---
title: Dispositivos MQTT y Tasmota
summary: Ejecuta en casa un pequeño broker MQTT para dispositivos con firmware Tasmota.
order: 1
source: 3
related: guides/zigbee2mqtt, guides/home-assistant, recipes/plugs, recipes/lights
---

Muchas recetas de esta ayuda hablan por MQTT con dispositivos que llevan el firmware [Tasmota](https://tasmota.github.io/docs/). Lo mismo sirve para [ESPHome](https://esphome.io/) y para un firmware que escribas tú. MQTT necesita un broker en tu red doméstica: un pequeño programa al que se conectan tanto los dispositivos como Node-RED.

```warning
Tus dispositivos se conectan a tu propio broker, nunca a este servicio. Solo los nodos de Node-RED se conectan a este servicio, y se encargan ellos de esa conexión. No pongas la contraseña de tu cuenta en ningún dispositivo.
```

## Un broker {#broker}

[Mosquitto](https://mosquitto.org/) es una opción muy usada. Funciona en una computadora pequeña siempre encendida, en Docker o como complemento de Home Assistant. Sigue su propia guía de instalación y:

- exige usuario y contraseña (pon `allow_anonymous false`),
- da a cada dispositivo su propio usuario, para poder quitar uno sin afectar a los demás,
- mantenlo en tu red doméstica: no abras su puerto a internet.

Para que un dispositivo no pueda leer ni cambiar los topics de otro, agrega un archivo ACL (`acl_file` en `mosquitto.conf`, consulta la [documentación de Mosquitto](https://mosquitto.org/man/mosquitto-conf-5.html)). Da a Node-RED todos los topics y a cada dispositivo solo los suyos:

```
user node-red
topic readwrite #

user kitchen-plug
topic readwrite +/kitchen-plug/#
```

Mosquitto lee el archivo al iniciar, o cuando se le pide que lo vuelva a cargar.

## Tasmota {#tasmota}

En la página web de Tasmota de cada dispositivo, abre **Configuration** y después **MQTT**, y escribe la dirección de tu broker, el usuario y la contraseña del dispositivo, y un topic como `kitchen-plug`. Tasmota escucha entonces en `cmnd/kitchen-plug/...` e informa en `stat/kitchen-plug/...` y `tele/kitchen-plug/...`. Consulta la [documentación de MQTT de Tasmota](https://tasmota.github.io/docs/MQTT/).

## En Node-RED {#node-red}

Agrega tu broker una sola vez en cualquier nodo **mqtt in** o **mqtt out** (el botón del lápiz junto a **Server**). Las recetas usan un broker llamado *Local MQTT broker* en `localhost`: cámbialo por el tuyo.

## ESPHome y tu propio firmware {#other-firmware}

ESPHome tiene un [componente MQTT](https://esphome.io/components/mqtt.html): dale la dirección de tu broker y un usuario, y publica el estado de cada entidad y escucha órdenes en topics con el nombre del dispositivo. Para tu propio firmware, elige un topic de órdenes y un topic de estado por dispositivo. En Node-RED, el flujo tiene la misma forma que las recetas de Tasmota: una función convierte cada orden en un mensaje MQTT y un nodo **mqtt in** devuelve el estado del dispositivo.

## Zigbee2MQTT y Home Assistant {#more}

- Dispositivos Zigbee a través de Zigbee2MQTT: consulta [Zigbee2MQTT](/help/guides/zigbee2mqtt).
- Dispositivos que ya controlas en Home Assistant: consulta [Home Assistant](/help/guides/home-assistant).
