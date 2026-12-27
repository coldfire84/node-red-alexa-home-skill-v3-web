---
title: Home Assistant
summary: Use Alexa and Google Home with devices you already control in Home Assistant, through Node-RED and its Home Assistant nodes.
order: 3
revision: 1
related: guides/zigbee2mqtt, guides/mqtt-tasmota, state/report-state
device: BrightnessController
---

If your devices already work in [Home Assistant](https://www.home-assistant.io/), Node-RED can pass voice commands to them. Node-RED sits in the middle: this service's node receives a command, and a Home Assistant node carries it out. Home Assistant itself does not connect to this service.

```note
You still add each device in **My Devices** here, with the name you will say. The flow links that device to an entity in Home Assistant, such as `light.lounge_lamp`.
```

## What you need {#need}

- Node-RED with the Home Assistant nodes. The simplest way is the Node-RED add-on in Home Assistant, which comes with the connection to Home Assistant already set up. If Node-RED runs somewhere else, install `node-red-contrib-home-assistant-websocket` from the palette, then add your Home Assistant address and a long-lived access token to its server settings.
- The nodes for this service in the same Node-RED: see [Install the Node-RED nodes](/help/start/install-nodes).
- A device here for each entity you want to control. This guide uses a Light / bulb with Power and Brightness.

## How the flow works {#shape}

```diagram
voice | You speak | "Hey Google, set [[device|Lounge Lamp]] to 40 percent"
workflow | Your device's node | Sends msg.command SetBrightness and msg.payload 40
gear | A function | Picks the Home Assistant action and its data
house | Action node | Calls light.turn_on on the entity in Home Assistant
light-bulb | Events: state node | Sees the entity change and reports its state back
```

The flow has two rows. The top row carries commands to Home Assistant. The bottom row watches the entity, so the Alexa and Google apps also show changes made in Home Assistant or at the switch.

## The nodes {#nodes}

- **alexa-smart-home-v3**: receives the commands for your device.
- **function** (Command to Home Assistant): turns each command into `msg.payload` with `action` and `data`.
- **Action** (Home Assistant nodes): set **Entity** to your light, for example `light.lounge_lamp`, and leave **Action** empty: the function supplies it.
- **Events: state** (Home Assistant nodes): set **Entity** to the same light.
- **function** (State from Home Assistant): turns the entity's state into `power` and `brightness`.
- **alexa-smart-home-v3-state**: sends that state to Alexa and Google.

The first function:

```js
// Turns commands into Home Assistant actions for a light
switch (msg.command) {
  case 'TurnOn':
    return { payload: { action: 'light.turn_on' } };
  case 'TurnOff':
    return { payload: { action: 'light.turn_off' } };
  case 'SetBrightness':
    return { payload: { action: 'light.turn_on', data: { brightness_pct: msg.payload } } };
  case 'AdjustBrightness':
    // Alexa only: "brighter" or "dim"
    return { payload: { action: 'light.turn_on', data: { brightness_step_pct: msg.payload } } };
}
return null;
```

The second function. The **Events: state** node puts the state, `on` or `off`, in `msg.payload`, and the whole entity in `msg.data.new_state`; Home Assistant gives brightness from 0 to 255:

```js
// The light changed in Home Assistant: tell Alexa and Google
const state = { power: msg.payload === 'on' ? 'ON' : 'OFF' };
const level = msg.data && msg.data.new_state && msg.data.new_state.attributes.brightness;
if (typeof level === 'number') state.brightness = Math.round(level / 2.55);
return { payload: { state }, acknowledge: true };
```

## Build it {#build}

1. Place an **alexa-smart-home-v3** node, a **function** node, and an **Action** node from the Home Assistant section of the palette, and wire them in a row.
2. Below them, place an **Events: state** node, a **function** node and an **alexa-smart-home-v3-state** node, and wire them in a row.
3. Paste the two functions above into the function nodes.
4. Double-click each node for this service, choose your account and your device, then choose **Done**. In both Home Assistant nodes, choose your server and your light.
5. Choose **Deploy**. Under the device's node you see **connected**.

## Try it {#example}

Say "Hey Google, set [[device|Lounge Lamp]] to 40 percent".

1. The device's node sends `msg.command` `SetBrightness` with `msg.payload` `40`.
2. The function passes this to the **Action** node:

```json
{ "action": "light.turn_on", "data": { "brightness_pct": 40 } }
```

3. Home Assistant turns the light on at 40%, and its state becomes `on` with a brightness of 102.
4. The **Events: state** node sees the change, and the second function sends `{ "power": "ON", "brightness": 40 }` to the state node. The Alexa and Google apps show the light on at 40%.

```check
Turn the light off in Home Assistant: within a few seconds the Alexa and Google apps show it as off. If they do not, check that both Home Assistant nodes use the same entity, and that **Report State** is on for the device here.
```

## Other entities {#other}

Switches and plugs use `switch.turn_on` and `switch.turn_off`; covers (blinds) use `cover.set_cover_position` with `position`; climate entities use `climate.set_temperature` with `temperature`. Home Assistant lists every action and its data under **Developer tools**, then **Actions**. See [state messages](/help/reference/state-messages) for the names the state node accepts.
