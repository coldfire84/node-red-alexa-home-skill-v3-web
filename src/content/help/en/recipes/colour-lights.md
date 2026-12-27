---
title: "Colour lights: colour and shades of white"
summary: Set a colour or a shade of white by name, for bulbs that support it.
order: 2
revision: 1
related: recipes/lights, reference/messages
device: ColorController
---

**Device type:** Light / bulb. **Interfaces:** Power, Brightness, Colour, Colour temperature (choose the ones your bulb has). For Colour temperature, set the range your bulb supports, in kelvin.

## What you can say {#say}

```say
"Alexa, set [[device]] to green"
"Alexa, set [[device]] to warm white"
"Hey Google, make [[device]] blue"
```

## The flow {#flow}

```flow colour-lights
```

## Import it {#import}

1. Choose **Copy flow**, then in Node-RED open the main menu and choose **Import**. Paste and choose **Import**.
2. Double-click each **alexa-smart-home-v3** node (and its state node), choose your account and your device, then choose **Done**.
3. Double-click **Send to the bulb** and choose your MQTT broker. The function sends to the Tasmota topic [[topic]], made from your device's name. If your bulb uses another topic, change it in the function.
4. Choose **Deploy**. Under the device's node you see **connected**.

## What arrives in your flow {#messages}

| You say | msg.command | msg.payload |
|---|---|---|
| "set to green" | `SetColor` | `{ "hue": 120, "saturation": 1, "brightness": 1 }` |
| "set to warm white" | `SetColorTemperature` | `2200` (kelvin) |
| "warmer", "cooler" (Alexa only) | `DecreaseColorTemperature`, `IncreaseColorTemperature` | the same as msg.command |

Alexa's named shades: warm white 2200, soft white 2700, white 4000, daylight 5500, cool white 7000.

```tip
Send colour or colour temperature as state, not both in one update: one replaces the other.
```
