---
title: Moving from another service
summary: Run this service alongside another one, then move your devices over.
order: 2
revision: 1
related: start/how-it-works
---

The nodes for this service and those of other similar services can run side by side, so you can test before you move.

1. Create an account here and follow [Get started](/help/start).
2. Add your devices here. While both services run, give them different names, so Alexa knows which one you mean.
3. Check your flows: this service sends `msg.command` and `msg.payload` (see [messages](/help/reference/messages)), response nodes use `msg.acknowledge`, and state nodes expect `msg.payload.state`.
4. Replace the other service's nodes with these, then remove the devices from the other service and from the Alexa app.

The services share no data: you need a new account here and your devices defined again.
