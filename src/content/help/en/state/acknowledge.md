---
title: Acknowledging commands
summary: Tell Alexa and Google whether a command worked, instead of assuming it did.
order: 2
revision: 2
related: state/report-state, reference/node-settings
---

Each **alexa-smart-home-v3** node has **Auto Acknowledge** turned on when you add it. The node then tells Alexa or Google straight away that the command worked. That is right for almost every flow.

## Checking first {#manual}

If you want to check that the device really did what it was asked (a garage door, say), turn **Auto Acknowledge** off and answer yourself:

1. Pass the message from the **alexa-smart-home-v3** node through your own nodes. Keep the original message: its hidden fields (`msg._messageId`, `msg._endpointId`, `msg._confId`) identify the command.
2. Set `msg.acknowledge` to `true` if it worked, `false` if not.
3. Send it to an **alexa-smart-home-v3-resp** node.

```warning
Answer within 1 second of the command. Alexa stops waiting after about 1.5 seconds and Google after 2 seconds, and then says the device is not responding. A response node that gets a late answer shows a warning in Node-RED.
```

With Auto Acknowledge off, messages arrive with `msg.acknowledge` set to `false`. Set it to `true` before they reach a state node too, or their state is not reported.
