---
title: MQTT devices and Tasmota
summary: Run a small MQTT broker at home for devices with Tasmota firmware.
order: 1
revision: 1
related: recipes/plugs, recipes/lights
---

Many recipes in this help talk to devices running [Tasmota](https://tasmota.github.io/docs/) firmware, over MQTT. MQTT needs a broker on your home network: a small program the devices and Node-RED both connect to. This is separate from the service's own connection, which the Node-RED nodes handle for you.

## A broker {#broker}

[Mosquitto](https://mosquitto.org/) is a popular choice. It runs on a Raspberry Pi, in Docker, or as a Node-RED add-on. Follow its own installation guide, and:

- require a username and password (set `allow_anonymous false`),
- give each device its own username, so you can remove one without affecting the others,
- keep it on your home network: do not forward its port from the internet.

## Tasmota {#tasmota}

In each device's Tasmota web page, open **Configuration**, then **MQTT**, and enter your broker's address, the device's username and password, and a topic such as `kitchen-plug`. Tasmota then listens on `cmnd/kitchen-plug/...` and reports on `stat/kitchen-plug/...` and `tele/kitchen-plug/...`. See the [Tasmota MQTT documentation](https://tasmota.github.io/docs/MQTT/).

## In Node-RED {#node-red}

Add your broker once in any **mqtt in** or **mqtt out** node (the pencil button next to **Server**). The recipes use a broker called *Local MQTT broker* on `localhost`: change it to your own.
