---
title: Commands are slow or fail
summary: What the Activity section in My Account shows, and what to change.
order: 8
revision: 2
contexts: troubleshoot
related: troubleshoot/not-responding, troubleshoot/node-disconnected, state/acknowledge
---

**My Account** has an **Activity** section with your last 20 commands and where the time goes for an average command. Commands should be answered within 1 second. Alexa stops waiting after about 1.5 seconds and Google Home after 2 seconds, so a slow answer and a failed one often have the same cause.

## Where the time goes {#parts}

A command passes through three parts:

- **Alexa relay:** the Alexa skill passing the command to this service. It is an estimate, and Google Home has no relay.
- **This service:** passing the command on to Node-RED and sending the answer back.
- **Your Node-RED and device:** from the command leaving this service to your flow's answer. Your internet connection, your flow and the device are all in this part.

## When most of the time is in Node-RED {#node-red}

This is the usual case.

1. **Auto Acknowledge:** with it on, the node answers as soon as the command arrives. With it off, the answer waits for your flow. See [acknowledging commands](/help/state/acknowledge).
2. **Slow steps in the flow:** a flow that waits for the device, or calls another service, before it answers adds that time to every command. Answer first, then do the slow part.
3. **Connection:** Node-RED on a busy or unreliable connection, or on a computer that sleeps, answers late. A Raspberry Pi on Wi-Fi with power saving on is a common example.

## Results in the list {#results}

- **No answer in time:** the node did not answer before Alexa or Google Home stopped waiting. Check that the node says connected and that your flow answers.
- **Answered too late:** an answer came after Alexa stopped waiting. Alexa had already said the device is not responding.
- **Node-RED offline:** Node-RED was not connected when the command arrived, so the service answered straight away. See [The node says disconnected](/help/troubleshoot/node-disconnected).
- **No bridge has this device:** Node-RED is online, but none of your bridges has a node for this device, so the service answered straight away. Add a node for it in Node-RED, or delete the device in My Devices.
- **Node-RED not answering:** several commands in a row had no answer, so the service answers straight away for a few minutes. It tries again once a minute.
- **Device not found:** Alexa or Google Home asked for a device that is no longer in My Devices. The service tells them it was deleted. If Alexa still lists it, ask Alexa to discover devices.
- **Node-RED error:** your flow answered that the command failed.

## How long it is kept {#history}

The daily counts are kept for 30 days. The last 20 commands are kept in memory only and are cleared when the service restarts. See the [privacy notice](/privacy#account-history).
