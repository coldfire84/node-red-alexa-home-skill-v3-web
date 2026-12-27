---
title: State messages
summary: The state names and values the state node accepts, and which interfaces show state.
order: 2
revision: 1
related: state/report-state, troubleshoot/wrong-state
---

Send state to an **alexa-smart-home-v3-state** node as `msg.payload.state`, with one or more of these names:

| Name | Value |
|---|---|
| `power` | `"ON"` or `"OFF"` |
| `brightness` | 0 to 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | 0 to 360, 0 to 1, 0 to 1 (send all three) |
| `colorTemperature` | kelvin |
| `percentage`, `percentageDelta` | 0 to 100, -100 to 100 |
| `rangeValue`, `rangeValueDelta` | a number |
| `temperature` | a number, in the device's scale |
| `thermostatSetPoint`, `targetSetpointDelta` | a number |
| `thermostatMode` | one of the device's modes, upper case: `HEAT` |
| `lock` | `"LOCKED"` or `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` or `"NOT_DETECTED"` |
| `input` | an input, such as `HDMI1` |
| `volume`, `volumeDelta`, `mute` | a number, a change, `"ON"` or `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } }, "acknowledge": true }
```

The names ending in Delta change the stored value, so the service needs a value first.

## Which interfaces show state {#support}

| Interface | Alexa app | Google Home |
|---|---|---|
| Power, Brightness, Colour, Colour temperature, Lock, Range, Thermostat | Yes | Yes |
| Percentage, Contact sensor, Motion sensor, Temperature sensor | Yes | No |
| Input, Speaker | No | Yes |
| Channel, Playback, Scene, Speaker (basic) | No | No |

Range state reaches Google for blinds, fans and thermostats only. For a thermostat, Google also shows the room temperature if you send `temperature`.
