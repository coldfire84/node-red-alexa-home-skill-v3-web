---
title: Device types and what each assistant supports
summary: Choose the right type and interfaces, and see what Alexa and Google do with them.
order: 1
revision: 7
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Each device has a **device type** (what it is) and one or more **interfaces** (what it can do). The type decides the icon and the words the assistants understand. The interfaces decide which commands reach your flow.

Alexa gets every interface. Google gets the interfaces that have a matching Google feature, and only for device types Google supports. You do not need separate devices for Alexa and Google.

## Device types {#types}

| Device type | Alexa | Google | Good for |
|---|---|---|---|
| Light / bulb | Yes | Yes | Lamps, bulbs, LED strips |
| Smart plug / socket | Yes | Yes | Anything plugged in: fans, heaters, kettles |
| Smart switch | Yes | Yes | Wall switches and relays |
| Fan | Yes | Yes | Fans with speeds |
| Interior blind, Exterior blind | Yes | Yes | Blinds, curtains, awnings |
| Thermostat / HVAC | Yes | Yes | Heating, air conditioning |
| Smart lock | Yes | Yes | Door locks |
| Activity / scene | Yes | Yes | Several devices at once ("movie night") |
| Multimedia | Yes | Yes | TVs, media players, receivers |
| Speaker | Yes | Yes | Amplifiers and speakers |
| Contact sensor | Yes | Yes | Doors and windows |
| Motion sensor | Yes | Yes | Motion detectors |
| Temperature / humidity sensor | Yes | Yes | Room or outdoor temperature and humidity |
| Advanced / other | Yes | No | Anything else (Alexa only) |

## Interfaces {#interfaces}

| Interface | What you can say | Alexa | Google |
|---|---|---|---|
| Power | "Turn on Kitchen Light" | Yes | Yes |
| Brightness | "Set Lounge Light to 50%", "Dim Lounge Light" | Yes | Set a level |
| Colour | "Set Lounge Light to green" | Yes | Yes |
| Colour temperature | "Set Lounge Light to warm white", "Make it cooler" | Yes | Set a shade |
| Percentage | "Set Bedroom Fan to 50%" | Yes | No |
| Range | "Open Kitchen Blind", "Set the fan speed to 3" | Yes | Blinds, fans and thermostats |
| Thermostat | "Set Thermostat to 21 degrees" | Yes | Yes |
| Lock | "Lock Front Door" | Yes | Yes, with an optional PIN |
| Scene | "Turn on Movie Night" | Turn on, and turn off when set | Turn on, and turn off when set |
| Input | "Change the input to HDMI 1 on AV Receiver" | Yes | Yes |
| Channel | "Change channel to 101 on Lounge TV" | Yes | By number |
| Playback | "Pause Kitchen TV" | Yes | Pause, resume, stop, next, previous |
| Speaker | "Set the volume on AV Receiver to 50" | Yes | Volume and mute |
| Speaker (basic) | "Turn up the volume on AV Receiver" | Yes | Volume up and down, mute |
| Contact sensor | "Is Kitchen Window open?" | Yes | Yes |
| Motion sensor | Starts an Alexa routine | Yes | Shown in the Google Home app |
| Temperature sensor | "What is the temperature in the Lounge?" | Yes | Yes |
| Humidity sensor | Shown with the device; Alexa lists no voice requests for it | Yes | Yes |

Version 0.5.0 of the Node-RED nodes passes every command in this table to your flow, from whichever assistant sends it. See [messages for each interface](/help/reference/messages) for what arrives. The input names are in [TVs and receivers](/help/recipes/locks-scenes-media#inputs).

## Things to know {#notes}

- **Thermostats** have one target temperature. Thermostats with separate heating and cooling targets are not supported. They need the Heat or Cool mode (Alexa requires one). Temperatures reach your flow in the device's own scale, from Alexa and from Google. A Fahrenheit thermostat used with Google needs version 0.6.0 of the Node-RED nodes.
- **Range** is 0 (closed) to 100 (open) for blinds, and 0 to 10 for other devices, with low (1), medium (5) and high (10).
- **Show as a curtain in Google Home** (for Interior blind) sends the blind to Google as a curtain, which takes the same commands. Alexa still gets a blind.
- **Colour temperature** needs a range in whole kelvin from 1000 to 10000. Alexa's named shades run from 2200 (warm white) to 7000 (cool white).
- **Speaker (basic)** cannot be set to a volume. Alexa and Google turn it up or down in steps.
- **Can be turned off** (for Activity / scene) lets you say "turn off" to a scene. See [turning a scene off](/help/recipes/locks-scenes-media#scene-off).
- **Speaker (basic)** with Google, and **Can be turned off**, need version 0.5.0 of the Node-RED nodes. They are offered once the service has seen a bridge with that version on your account, and none older.
- **Sensors** take no commands. Turn on Report state and send their state from your flow. Google shows a sensor once the service has sent Google your device list, and its reading once your flow has reported one.
- A thermostat's temperature range is sent to Google too, so Google offers only temperatures within it.
- **Humidity** can be added to a temperature sensor or a thermostat. It needs version 0.6.0 of the Node-RED nodes, which send `humidity` to the service.
- Alexa features vary by country and language. Amazon lists them on its [list of interfaces](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).

## Names in the Alexa and Google documentation {#names}

Amazon and Google each have their own name for every interface. Use these names to look them up in the [Alexa](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html) and [Google](https://developers.home.google.com/cloud-to-cloud/traits) developer documentation.

| Interface | Alexa interface | Google trait |
|---|---|---|
| Power | `Alexa.PowerController` | `OnOff` |
| Brightness | `Alexa.BrightnessController` | `Brightness` |
| Colour | `Alexa.ColorController` | `ColorSetting` |
| Colour temperature | `Alexa.ColorTemperatureController` | `ColorSetting` |
| Percentage | `Alexa.PercentageController` | none |
| Range | `Alexa.RangeController` | `OpenClose` (blinds), `FanSpeed` (fans and thermostats) |
| Thermostat | `Alexa.ThermostatController`, one setpoint | `TemperatureSetting` |
| Lock | `Alexa.LockController` | `LockUnlock` |
| Scene | `Alexa.SceneController` | `Scene` |
| Input | `Alexa.InputController` | `InputSelector` |
| Channel | `Alexa.ChannelController` | `Channel` |
| Playback | `Alexa.PlaybackController` | `TransportControl`, `MediaState` |
| Speaker | `Alexa.Speaker` | `Volume` |
| Speaker (basic) | `Alexa.StepSpeaker` | `Volume` (one-way, with no volume level) |
| Contact sensor | `Alexa.ContactSensor` | `OpenClose` |
| Motion sensor | `Alexa.MotionSensor` | `OccupancySensing` |
| Temperature sensor | `Alexa.TemperatureSensor` | `TemperatureSetting` (room temperature) |
| Humidity sensor | `Alexa.HumiditySensor` | `HumiditySetting` (sensors), `TemperatureSetting` (thermostats) |
