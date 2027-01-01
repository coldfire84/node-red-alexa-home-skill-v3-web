---
title: Messages for each interface
summary: What msg.command and msg.payload hold for every command.
order: 1
revision: 6
related: reference/state-messages, devices/types
---

Every message from an **alexa-smart-home-v3** node has `msg.command` (the command) and `msg.payload` (its value), the same for Alexa and Google wherever both send the command. It also has `msg.name` (the device's name), `msg.topic` (the node's Topic setting, empty unless you set one) and `msg.acknowledge`.

Alexa messages also have `msg.extraInfo`, which is usually empty. Google messages have `msg.params`, which holds Google's own parameters. Keep `msg._messageId`, `msg._endpointId` and `msg._confId` if you send the message to a response node.

| Interface | msg.command | msg.payload | From |
|---|---|---|---|
| Power | `TurnOn`, `TurnOff` | `"ON"`, `"OFF"` | Both |
| Brightness | `SetBrightness` | 0 to 100 | Both |
| Brightness | `AdjustBrightness` | -100 to 100 | Alexa |
| Colour | `SetColor` | `{ hue: 0-360, saturation: 0-1, brightness: 0-1 }` | Both |
| Colour temperature | `SetColorTemperature` | kelvin, such as 2700 | Both |
| Colour temperature | `IncreaseColorTemperature`, `DecreaseColorTemperature` | the same as msg.command | Alexa |
| Percentage | `SetPercentage`, `AdjustPercentage` | 0 to 100, -100 to 100 | Alexa |
| Range | `SetRangeValue` | 0 to 100 (blinds), 0 to 10 (others); Google fans `"S1"` to `"S10"` | Both |
| Range | `AdjustRangeValue` | a change, such as -10 | Alexa |
| Thermostat | `SetTargetTemperature` | a temperature | Both |
| Thermostat | `AdjustTargetTemperature` | a change, such as 1 or -1 | Alexa |
| Thermostat | `SetThermostatMode` | `AUTO`, `COOL`, `HEAT`, `ECO`, `OFF`, `ON` (Google) | Both |
| Lock | `Lock`, `Unlock` | the same as msg.command | Both |
| Scene | `Activate` | `"ON"` | Both |
| Scene | `Deactivate` | `"OFF"` | Both |
| Input | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Both |
| Channel | `ChangeChannel` | `"101"` or a name such as `"BBC 1"` | Both |
| Channel | `SkipChannels` | how many channels to move, such as 1 or -1 | Both |
| Playback | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | the same as msg.command | Both |
| Speaker | `SetVolume` | 0 to 100 | Both |
| Speaker | `AdjustVolume` | a change, such as 10 or -10; from Google, a number of steps | Both |
| Speaker (basic) | `AdjustVolume` | a number of steps, such as 10 or -10 | Alexa |
| Speaker | `SetMute` | `"ON"`, `"OFF"` | Both |
| Speaker (basic) | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Thermostat temperatures arrive in the device's own scale, from both, and the commands also have `msg.temperatureScale`: `CELSIUS` or `FAHRENHEIT`. A request in the other scale is converted first. A Fahrenheit thermostat used with Google needs version 0.6.0 of the Node-RED nodes for the right label.

- `ON` comes from Google only. It asks the thermostat to go back to the mode it had before it was turned off. The state node does not accept `ON` as state: switch your heating back to its last mode and report that mode, such as `HEAT`. See [thermostats](/help/recipes/thermostats#on).
- Google sends Playback as `Play`, `Pause`, `Stop`, `Next` and `Previous`.
- Google changes channels by number. Alexa also gives a channel's name.
- The nodes pass on `Deactivate` when Alexa or Google sends it. This service sets up scenes as ones that cannot be turned off, so it does not normally arrive.
- Google's request to go back to the last channel (`returnChannel`) is not supported: it is answered as failed.
- A command the nodes do not support is answered as failed straight away, and the node shows a warning that names it.

An example, for "Alexa, set Bedroom Light to 80%":

```json
{
  "topic": "",
  "name": "Bedroom Light",
  "command": "SetBrightness",
  "payload": 80,
  "acknowledge": true,
  "extraInfo": {}
}
```
