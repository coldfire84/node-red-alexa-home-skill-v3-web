---
title: Node settings
summary: The settings of the account, command, state and response nodes.
order: 3
revision: 2
related: start/install-nodes, state/acknowledge
---

The package `node-red-contrib-alexa-smart-home` adds four nodes. This page describes version 0.5.0, which needs Node-RED 4.1 or later and Node.js 22.9 or later. The edit dialog of each node shows the version at the bottom.

| Node | What it does | Settings |
|---|---|---|
| Account (configuration) | Signs in to the service | Username, Password, MQTT Hostname and Web API Hostname (leave as they are) |
| alexa-smart-home-v3 | Sends each command for a device into your flow | Account, Device, Auto Acknowledge, Topic (copied to `msg.topic`) |
| alexa-smart-home-v3-state | Reports a device's state | Account, Device |
| alexa-smart-home-v3-resp | Answers a command when Auto Acknowledge is off | none |

- Add your account once and use it in every flow.
- In the account's settings, **Check account** tests the username and password before you deploy. It shows how many devices the account has, or why sign-in failed.
- Use one command node and one state node per device.
- The **Device** list loads when you choose the account. After you add a device on this site, use the refresh button next to the list to see it.
- Each node shows **connected** or **disconnected** underneath.

Version 0.5.0 has no Context Store setting and no setting to send state only for listed devices. The nodes keep the last state of each device in memory, and send state only for devices on your account. Flows made with older versions keep working.
