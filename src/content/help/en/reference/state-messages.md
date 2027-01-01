---
title: State messages
summary: The state names and values the state node accepts, and which interfaces show state.
order: 2
revision: 4
related: state/report-state, troubleshoot/wrong-state
---

Send state to an **alexa-smart-home-v3-state** node as `msg.payload.state`, with one or more of these names:

| Name | Value |
|---|---|
| `power` | `"ON"` or `"OFF"` |
| `brightness` | a whole number, 0 to 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | 0 to 360, 0 to 1, 0 to 1 (send all three) |
| `colorTemperature` | kelvin, a whole number from 1000 to 10000 |
| `percentage`, `percentageDelta` | a whole number from 0 to 100, a change from -100 to 100 |
| `rangeValue`, `rangeValueDelta` | a number |
| `temperature` | a number, in the device's scale |
| `humidity` | a number from 0 to 100, the relative humidity (devices with the Humidity interface) |
| `thermostatSetPoint`, `targetSetpointDelta` | -100 to 100, a number |
| `thermostatMode` | `AUTO`, `COOL`, `ECO`, `EM_HEAT`, `HEAT` or `OFF`, one of the device's modes |
| `lock` | `"LOCKED"` or `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` or `"NOT_DETECTED"` |
| `input` | an input, such as `HDMI1` |
| `volume`, `volumeDelta`, `mute` | a whole number from 0 to 100, a change from -100 to 100, `"ON"` or `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } } }
```

A message your flow builds, with no `msg.command`, needs no `msg.acknowledge`: the state node treats it as acknowledged. The state node uses only `msg.payload`, plus `msg.command` and `msg.acknowledge` when the message comes from a command node. It ignores `msg.topic`.

The state node checks each value before it sends it. A value outside these rules is not sent, and the node warns with what to fix, for example `brightness must be a whole number from 0 to 100; got 500`. A name that is not in the list is not sent either. `thermostatMode` `ON` is refused: report the mode the thermostat is in instead.

The names ending in Delta change the stored value, so the service needs a value first.

`percentage` is the Percentage interface, such as a fan's speed. It is not humidity: send `humidity` for that. Version 0.6.0 of the Node-RED nodes is needed for `humidity`.

## Which interfaces show state {#support}

| Interface | Alexa app | Google Home |
|---|---|---|
| Power, Brightness, Colour, Colour temperature, Lock, Range, Thermostat, Contact sensor | Yes | Yes |
| Percentage, Motion sensor, Temperature sensor | Yes | No |
| Humidity sensor | Yes | Thermostats only |
| Input, Speaker | No | Yes |
| Channel, Playback, Scene, Speaker (basic) | No | No |

Range state reaches Google for blinds, fans and thermostats only. For a thermostat, Google also shows the room temperature if you send `temperature`, and the humidity if you send `humidity` as well.
