---
title: The app shows the wrong state
summary: When the Alexa or Google app shows a light as off when it is on, or an old temperature.
order: 3
revision: 1
related: state/report-state, reference/state-messages
---

The apps show the last state your flow reported. If it is wrong, the flow is not reporting a change.

1. **Is Report State on** for the device? See [reporting state](/help/state/report-state).
2. **Does the state node get the change?** Add a debug node before the state node. Changes made at the device itself (its button, a timer) need an out-of-band update from your flow.
3. **Is the message in the right format?** It must be `msg.payload.state` with the right names and values. See [state messages](/help/reference/state-messages). Look for warnings in the Node-RED debug sidebar.
4. **Is `msg.acknowledge` true?** With Auto Acknowledge off, commands arrive with `false` and their state is not reported.
5. **Relative changes:** "brighter" or "raise the temperature" are not turned into state. Report the resulting value instead.
6. **Same value twice:** an update identical to the last is dropped, so repeated small changes can be lost. Report the result (`volume: 40`), not a change (`volumeDelta: 5`).
