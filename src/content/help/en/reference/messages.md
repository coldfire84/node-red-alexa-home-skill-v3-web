---
title: Messages for each interface
summary: What msg.command and msg.payload hold for every command.
order: 1
revision: 2
related: reference/state-messages, devices/types
---

Every message from an **alexa-smart-home-v3** node has `msg.command` (the command) and `msg.payload` (its value), the same for Alexa and Google wherever both send the command. It also has `msg.name` (the device's name) and `msg.acknowledge`.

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
| Input | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Alexa |
| Channel | `ChangeChannel` | `"101"` or a name such as `"BBC 1"` | Alexa |
| Playback | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | the same as msg.command | Alexa |
| Speaker | `SetVolume` | 0 to 100 | Both |
| Speaker, Speaker (basic) | `AdjustVolume` | a change; steps for Speaker (basic) | Alexa |
| Speaker | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Alexa thermostat commands also have `msg.temperatureScale` (`CELSIUS` or `FAHRENHEIT`). Google thermostat commands are always in degrees Celsius.

An example, for "Alexa, set Bedroom Light to 80%":

```json
{
  "name": "Bedroom Light",
  "command": "SetBrightness",
  "payload": 80,
  "acknowledge": true,
  "extraInfo": {}
}
```
