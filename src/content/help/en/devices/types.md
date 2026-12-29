---
title: Device types and what each assistant supports
summary: Choose the right type and interfaces, and see what Alexa and Google do with them.
order: 1
revision: 2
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
| Contact sensor | Yes | No | Doors and windows |
| Motion sensor | Yes | No | Motion detectors |
| Temperature sensor | Yes | No | Room or outdoor temperature |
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
| Scene | "Turn on Movie Night" | Yes | Yes |
| Input | "Change the input to HDMI 1 on AV Receiver" | Yes | Not passed to Node-RED |
| Channel | "Change channel to 101 on Lounge TV" | Yes | Not passed to Node-RED |
| Playback | "Pause Kitchen TV" | Yes | No |
| Speaker | "Set the volume on AV Receiver to 50" | Yes | Volume only |
| Speaker (basic) | "Turn up the volume on AV Receiver" | Yes | No |
| Contact sensor | "Is Kitchen Window open?" | Yes | No |
| Motion sensor | Starts an Alexa routine | Yes | No |
| Temperature sensor | "What is the temperature in the Lounge?" | Yes | No |

"Not passed to Node-RED": the service receives these Google commands, but the current Node-RED nodes (version 0.4.68) do not pass them to your flow and show a "Google Assistant command unsupported!" warning instead. Use Alexa for them.

## Things to know {#notes}

- **Thermostats** need the Heat or Cool mode (Alexa requires one). Google always uses degrees Celsius, whatever scale you set, so use Celsius for a thermostat you control with Google.
- **Range** is 0 (closed) to 100 (open) for blinds, and 0 to 10 for other devices, with low (1), medium (5) and high (10).
- **Colour temperature** needs a range in whole kelvin from 1000 to 10000. Alexa's named shades run from 2200 (warm white) to 7000 (cool white).
- **Sensors** take no commands. Turn on Report state and send their state from your flow.
- Alexa features vary by country and language. Amazon lists them on its [list of interfaces](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).
