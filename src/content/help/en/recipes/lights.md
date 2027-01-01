---
title: "Lights: on, off and brightness"
summary: Turn a light on and off and set its brightness, and show its state in the Alexa and Google apps.
order: 1
revision: 4
related: recipes/colour-lights, state/report-state, devices/types
device: BrightnessController
---

**Device type:** Light / bulb. **Interfaces:** Power, Brightness. Works with Alexa and Google. Turn on **Report state** for the device.

## What you can say {#say}

```say
"Alexa, turn on [[device]]"
"Hey Google, set [[device]] to 40 percent"
"Alexa, dim [[device]]"
```

## The flow {#flow}

The function turns each command into a message for a light running Tasmota firmware, sent over MQTT. For another kind of light, change the function, or replace it and the MQTT node with the nodes for your light.

```flow lights
```

## Import it {#import}

1. Choose **Copy flow**, then in Node-RED open the main menu and choose **Import**. Paste and choose **Import**.
2. Double-click each **alexa-smart-home-v3** node (and its state node), choose your account and your device, then choose **Done**.
3. Double-click **Send to the light** and choose your MQTT broker. The function sends to the Tasmota topic [[topic]], made from your device's name. If your light uses another topic, change it in the function.
4. Choose **Deploy**. Under the device's node you see **connected**.

## What arrives in your flow {#messages}

| You say | msg.command | msg.payload |
|---|---|---|
| "turn on" | `TurnOn` | `"ON"` |
| "turn off" | `TurnOff` | `"OFF"` |
| "set to 40 percent" | `SetBrightness` | `40` |
| "brighter", "dim" (Alexa only) | `AdjustBrightness` | `25` or `-25` |

Every message also has `msg.name` (the device's name) and `msg.acknowledge`. See [messages for each interface](/help/reference/messages).

## Showing the light's state {#state}

The flow sends each command to the state node too, so the Alexa and Google apps show the light as on or off and at the brightness you set. For "brighter" and "dim", the state node adds the change to the brightness it last reported. With version 0.6.0 of the Node-RED nodes it keeps that brightness when you deploy, and after Node-RED starts it uses the last brightness the service has, once it has the device list. Report the light's real brightness from your flow when you can (see [reporting state](/help/state/report-state)).
