---
title: MQTT devices and Tasmota
summary: Run a small MQTT broker at home for devices with Tasmota firmware.
order: 1
revision: 3
related: guides/zigbee2mqtt, guides/home-assistant, recipes/plugs, recipes/lights
---

Many recipes in this help talk to devices running [Tasmota](https://tasmota.github.io/docs/) firmware, over MQTT. The same works for [ESPHome](https://esphome.io/) and for firmware you write yourself. MQTT needs a broker on your home network: a small program the devices and Node-RED both connect to.

```warning
Your devices connect to your own broker, never to this service. Only the Node-RED nodes connect to this service, and they handle that connection for you. Do not put your account password on a device.
```

## A broker {#broker}

[Mosquitto](https://mosquitto.org/) is a popular choice. It runs on a small always-on computer, in Docker, or as a Home Assistant add-on. Follow its own installation guide, and:

- require a username and password (set `allow_anonymous false`),
- give each device its own username, so you can remove one without affecting the others,
- keep it on your home network: do not forward its port from the internet.

To stop one device from reading or changing another's topics, add an ACL file (`acl_file` in `mosquitto.conf`, see the [Mosquitto documentation](https://mosquitto.org/man/mosquitto-conf-5.html)). Give Node-RED every topic and each device only its own:

```
user node-red
topic readwrite #

user kitchen-plug
topic readwrite +/kitchen-plug/#
```

Mosquitto reads the file when it starts, or when it is told to reload.

## Tasmota {#tasmota}

In each device's Tasmota web page, open **Configuration**, then **MQTT**, and enter your broker's address, the device's username and password, and a topic such as `kitchen-plug`. Tasmota then listens on `cmnd/kitchen-plug/...` and reports on `stat/kitchen-plug/...` and `tele/kitchen-plug/...`. See the [Tasmota MQTT documentation](https://tasmota.github.io/docs/MQTT/).

## In Node-RED {#node-red}

Add your broker once in any **mqtt in** or **mqtt out** node (the pencil button next to **Server**). The recipes use a broker called *Local MQTT broker* on `localhost`: change it to your own.

## ESPHome and your own firmware {#other-firmware}

ESPHome has an [MQTT component](https://esphome.io/components/mqtt.html): give it your broker's address and a username, and it publishes each entity's state and listens for commands on topics under the device's name. For your own firmware, choose a command topic and a state topic per device. In Node-RED, the flow is the same shape as the Tasmota recipes: a function turns each command into an MQTT message, and an **mqtt in** node passes the device's state back.

## Zigbee2MQTT and Home Assistant {#more}

- Zigbee devices through Zigbee2MQTT: see [Zigbee2MQTT](/help/guides/zigbee2mqtt).
- Devices you already control in Home Assistant: see [Home Assistant](/help/guides/home-assistant).
