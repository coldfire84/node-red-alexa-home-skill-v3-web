---
title: "Sensors: temperature, humidity, motion and contact"
summary: Send sensor readings to Alexa and Google, to ask for them or to start Alexa routines.
order: 6
revision: 4
related: state/report-state, reference/state-messages
---

**Device types:** Temperature / humidity sensor, Motion sensor, Contact sensor, each with the interface of the same name. Add the **Humidity** interface to a temperature sensor that also reads humidity. Turn on **Report state** for each.

Sensors take no commands: your flow sends their readings to a state node.

## What you can say {#say}

```say
"Alexa, what is the temperature in the lounge?"
"Alexa, is Back Door open?"
```

Amazon lists no voice request for humidity: Alexa gets the reading, and the Alexa app shows it with the device.

A motion or contact sensor can also start an Alexa routine: in the Alexa app, create a routine and choose the sensor under **Smart Home** when you set what starts it.

## In Google Home {#google}

Google shows temperature, humidity, motion and contact sensors in the Google Home app, with their readings. A motion sensor shows as occupied or not.

```say
"Hey Google, what is the temperature in the lounge?"
```

A new sensor shows a reading only after your flow has sent one. Until then Google shows it as not ready.

## The flow {#flow}

Three rows, one per sensor. Each listens to a Tasmota topic and sends the reading to that sensor's state node. Choose a different device in each state node. The first row sends the humidity too when the sensor reads it.

```flow sensors
```

## What to send {#state}

| Sensor | State to send |
|---|---|
| Temperature | `{ "temperature": 21.5 }` in the device's scale |
| Humidity | `{ "humidity": 48 }`, the relative humidity from 0 to 100 (needs Node-RED nodes 0.6.0) |
| Motion | `{ "motion": "DETECTED" }` or `"NOT_DETECTED"` |
| Contact | `{ "contact": "DETECTED" }` (open) or `"NOT_DETECTED"` (closed) |

Amazon asks for at least 30 seconds between a motion sensor's `DETECTED` and its `NOT_DETECTED` (see [Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html)). Many sensors wait that long by themselves. If yours clears sooner, hold `NOT_DETECTED` back in your flow, for example with a trigger node.

For most automations, Node-RED itself is quicker and more reliable than an Alexa routine: use Alexa when you want it to speak or to control devices only Alexa knows.
