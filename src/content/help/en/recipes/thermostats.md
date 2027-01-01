---
title: "Thermostats: temperature and mode"
summary: Set a target temperature and a mode, and show the room temperature.
order: 4
revision: 4
related: devices/types, state/report-state, reference/state-messages
---

**Device type:** Thermostat / HVAC. **Interface:** Thermostat. On a new device, Temperature sensor is ticked with it, to report the room temperature; untick it if your thermostat has no sensor. Add Humidity to report the humidity too; Google shows both. Choose the modes your heating has; Heat or Cool is required. Turn on **Report state**. A thermostat has one target temperature: thermostats with separate heating and cooling targets are not supported.

Google shows humidity only while the thermostat reports its mode, its target temperature and the room temperature.

```warning
A Fahrenheit thermostat used with Google needs version 0.6.0 of the Node-RED nodes, which label Google's commands with the device's scale.
```

## What you can say {#say}

```say
"Alexa, set [[device|Hall Thermostat]] to 21 degrees"
"Alexa, raise the temperature on [[device|Hall Thermostat]]"
"Hey Google, set [[device|Hall Thermostat]] to heat"
```

## The flow {#flow}

The function keeps the target temperature and the mode, reports them as state, and passes them to the debug node: replace that with the nodes for your heating. The bottom row reports the room temperature from a Tasmota sensor.

```flow thermostats
```

## Import it {#import}

1. Choose **Copy flow**, then in Node-RED open the main menu and choose **Import**. Paste and choose **Import**.
2. Double-click each **alexa-smart-home-v3** node (and its state node), choose your account and your device, then choose **Done**.
3. Choose your MQTT broker in **tele/hall-sensor/SENSOR** and change it to your sensor's topic.
4. Choose **Deploy**. Under the device's node you see **connected**.

## What arrives in your flow {#messages}

| You say | msg.command | msg.payload |
|---|---|---|
| "set to 21 degrees" | `SetTargetTemperature` | `21` |
| "raise the temperature" (Alexa only) | `AdjustTargetTemperature` | `1` or `-1` |
| "set to heat" | `SetThermostatMode` | `HEAT`, `COOL`, `AUTO`, `ECO`, `OFF` or `ON` (Google only) |

Temperatures arrive in the device's own scale, from Alexa and from Google, with `msg.temperatureScale` set to `CELSIUS` or `FAHRENHEIT`. The service converts a request in the other scale, to the nearest half degree Celsius or whole degree Fahrenheit. A temperature outside the range set for the device is refused before it reaches your flow. A change is checked too once the service knows the target temperature, so report it from your flow.

## The On mode {#on}

On is a Google mode. When Google sets a thermostat to on, your flow gets `SetThermostatMode` with `ON`. Google means "go back to the mode before it was turned off". The state node does not accept `ON` as `thermostatMode`, so do not report it. Switch your heating back to its last mode and report that mode, such as `HEAT`. The flow above does this.
