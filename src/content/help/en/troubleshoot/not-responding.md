---
title: Alexa says "device is not responding"
summary: Checks in order, for one device or for all of them.
order: 1
revision: 4
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

First, narrow it down.

- **All devices stopped?** Start with checks 1 to 3, for the account and the Node-RED connection.
- **One device?** Start with checks 4 to 7, for that device's flow.
- **Never worked?** Go through [Get started](/help/start) again, step by step.

## 1. Check the node is connected {#connected}

In Node-RED, look under any **alexa-smart-home-v3** node. It should say **connected** with a green dot. If not, see [The node says disconnected](/help/troubleshoot/node-disconnected).

## 2. Check the command reaches Node-RED {#debug}

Add a **debug** node after the device's **alexa-smart-home-v3** node, set it to show the complete message, and deploy. Give the voice command again and watch the debug sidebar.

- If a message arrives, the service and the node are working. Go to check 4.
- If no message arrives, go to check 3.

## 3. Check the account is linked {#linked}

Open the Alexa or Google Home app and check that the skill or service is still linked. If you changed your password or deleted tokens, link it again: [Connect Alexa](/help/start/connect-alexa) or [Connect Google Home](/help/start/connect-google).

## 4. Check the node acknowledges the command {#acknowledge}

With **Auto Acknowledge** off, your flow must answer within 1 second. Alexa stops waiting after about 1.5 seconds and Google after 2 seconds, and then says the device is not responding. Turn it back on, or see [acknowledging commands](/help/state/acknowledge).

## 5. Check the Report state setting {#report-state}

If **Report state** is on but your flow never sends state, Alexa may show the device as not responding. Send state, or turn Report state off. See [reporting state](/help/state/report-state).

## 6. Check the device name {#renamed}

Alexa uses the new name a few seconds after you save. Check the name you say matches the name in **My Devices**, and update routines that used the old one.

## 7. Check your own MQTT broker {#local-broker}

If your devices use MQTT, the broker on your home network (Mosquitto, for example) must be running. If it is down, the command reaches Node-RED but not the device. Look under your **mqtt in** and **mqtt out** nodes: they say **connected** while the broker is up.

## If it still does not work {#still}

Read the Node-RED log. The nodes write what they do there, with warnings that say what went wrong. It is in the terminal where Node-RED runs, or with Docker, run `docker logs -f` with the name of your Node-RED container.

Check whether you have reached a [limit](/help/troubleshoot/limits), then see [asking for help](/help/troubleshoot/asking-for-help).
