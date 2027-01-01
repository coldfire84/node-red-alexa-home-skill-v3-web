---
title: The app shows the wrong state
summary: When the Alexa or Google app shows a light as off when it is on, or an old temperature.
order: 3
revision: 3
related: state/report-state, reference/state-messages
---

The apps show the last state your flow reported. If it is wrong, the flow is not reporting a change.

1. **Is Report state on** for the device? See [reporting state](/help/state/report-state).
2. **Does the state node get the change?** Add a debug node before the state node. Changes made at the device itself (its button, a timer) need an out-of-band update from your flow.
3. **Is the message in the right format?** It must be `msg.payload.state` with the right names and values. See [state messages](/help/reference/state-messages). Look for warnings in the Node-RED debug sidebar: the state node says what to fix, for example `brightness must be a whole number from 0 to 100; got 500`.
4. **Is `msg.acknowledge` true?** With Auto Acknowledge off, commands arrive with `false` and their state is not reported.
5. **Relative changes:** for "brighter" or "raise the temperature", the state node adds the change to the last state it reported. Version 0.6.0 of the Node-RED nodes keeps that state when you deploy, and after Node-RED starts it uses the last state the service has, once it has the device list. Older versions do not know the state after a start or a deploy. Send the device's real state from your flow once, and after any change made at the device.
6. **Same value twice:** a repeat of the last state your flow sent is dropped, and updates within half a second of each other are combined. Report the result (`volume: 40`) rather than a change (`volumeDelta: 5`) where you can, so the app shows the real value.
