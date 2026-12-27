---
title: Show state in the Alexa and Google apps
summary: Let the apps show whether a light is on, and let sensors start Alexa routines.
order: 1
revision: 1
contexts: report-state
related: state/acknowledge, reference/state-messages, troubleshoot/wrong-state
---

State reporting lets the Alexa and Google Home apps show the state of your devices, such as whether a light is on or how warm the room is, and lets Alexa routines start from sensors. It is optional: voice commands work without it.

## Turn on Report state {#turn-on}

1. In **My Devices**, choose **Edit** for the device.
2. Under **State reporting**, turn on **Report state** and choose **Save**.

```warning
Turn Report State off for any device you do not send state for. Otherwise Alexa asks for a state that never changes, and may show the device as not responding.
```

## Send state from your flow {#send}

Add an **alexa-smart-home-v3-state** node for the device and send it messages. There are two ways, and most flows use both:

1. **After a command:** wire the **alexa-smart-home-v3** node straight to the state node. The state node turns the command into state for you, for example `TurnOn` into `power: "ON"`.
2. **When the device changes by itself** (its own button, a timer, another app): send the new state from your own function node. This is an out-of-band update:

```js
return { payload: { state: { power: msg.payload } }, acknowledge: true };
```

The [plug recipe](/help/recipes/plugs) shows both. Use one state node per device, for the same device as its command node.

## What the state node cannot convert {#limits}

- Relative changes ("brighter", "warmer", "raise the temperature") are not turned into state: work out the new value in your flow and send it.
- Scenes, channel changes and playback have no state: do not wire them to the state node.
- Google sends fan speeds as `"S1"` to `"S10"`: turn them into numbers first.
- Do not copy `msg.command` into your own state messages.

## When the apps update {#when}

Lights, plugs, locks, thermostats, fans, blinds and (Alexa only) contact and motion sensors are updated in Alexa and Google straight away. Other device types show the stored state when the app asks, for example when you open the device. An update identical to the last one is dropped, and updates sent within about a second of each other may be combined.

Not every interface has a state: see [state messages](/help/reference/state-messages).
