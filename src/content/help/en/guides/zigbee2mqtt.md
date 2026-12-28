---
title: Zigbee2MQTT
summary: Use Alexa and Google Home with Zigbee devices you run through Zigbee2MQTT, using Node-RED's MQTT nodes.
order: 2
revision: 2
related: guides/mqtt-tasmota, guides/home-assistant, recipes/lights
device: BrightnessController
---

[Zigbee2MQTT](https://www.zigbee2mqtt.io/) puts each Zigbee device on your home MQTT broker. Node-RED connects to the same broker, so a flow can turn a voice command into a Zigbee2MQTT message, and the device's updates into state for the Alexa and Google apps.

```note
Zigbee2MQTT and your devices only talk to your own broker. The Node-RED nodes are the only part that connects to this service.
```

## What you need {#need}

- Zigbee2MQTT running and connected to a broker on your home network (see [MQTT devices and Tasmota](/help/guides/mqtt-tasmota) for setting up a broker).
- The nodes for this service in Node-RED: see [Install the Node-RED nodes](/help/start/install-nodes).
- A device here for each Zigbee device you want to control, with the name you will say. This guide uses a Light / bulb with Power and Brightness.

## How the flow works {#shape}

```diagram
voice | You speak | "Alexa, set [[device]] to 40 percent"
workflow | Your device's node | Sends msg.command SetBrightness and msg.payload 40
gear | A function | Builds a Zigbee2MQTT message
broker | mqtt out | Publishes it on `zigbee2mqtt/[[topic]]/set`
light-bulb | Zigbee2MQTT | Sets the light, then reports its new state
```

The bottom row of the flow listens on the light's own topic. Whenever Zigbee2MQTT reports the light, also after someone uses its switch, the flow sends the new state to the state node.

## The nodes {#nodes}

- **alexa-smart-home-v3**: receives the commands for your device.
- **function** (Command to Zigbee2MQTT): turns each command into a JSON message for the topic `zigbee2mqtt/[[topic]]/set`.
- **mqtt out**: publishes it to your broker.
- **mqtt in**: listens on the light's topic, with the output set to a parsed JSON object.
- **function** (State from Zigbee2MQTT): turns the report into `power` and `brightness`.
- **alexa-smart-home-v3-state**: sends that state to Alexa and Google.

## The flow {#flow}

```flow zigbee2mqtt
```

## Import it {#import}

1. Choose **Copy flow**, then in Node-RED open the main menu and choose **Import**. Paste and choose **Import**.
2. Double-click each **alexa-smart-home-v3** node (and its state node), choose your account and your device, then choose **Done**.
3. Choose your broker in both MQTT nodes. The flow uses the topic [[topic]], made from your device's name. Zigbee2MQTT uses the device's friendly name instead. If the two names differ, change the name in the first function and in the **mqtt in** node.
4. Choose **Deploy**. Under the device's node you see **connected**.

## Try it {#example}

Say "Alexa, set [[device]] to 40 percent".

1. The device's node sends `msg.command` `SetBrightness` with `msg.payload` `40`.
2. The function sends this to the topic `zigbee2mqtt/[[topic]]/set`:

```json
{ "state": "ON", "brightness": 102 }
```

3. Zigbee2MQTT sets the light and publishes its state on `zigbee2mqtt/[[topic]]`, for example `{ "state": "ON", "brightness": 102, "linkquality": 120 }`.
4. The second function sends `{ "power": "ON", "brightness": 40 }` to the state node, and the Alexa and Google apps show the light on at 40%.

```check
Open the debug sidebar and add a **debug** node after the **mqtt in** node. Each change of the light shows there. If nothing arrives, check the friendly name and that both MQTT nodes use the same broker as Zigbee2MQTT.
```

## Other Zigbee devices {#other}

The same flow works for plugs, sensors and blinds if you change the two functions. Zigbee2MQTT lists each device's properties on its page in the Zigbee2MQTT frontend, under **Exposes**. See [state messages](/help/reference/state-messages) for the names the state node accepts.
