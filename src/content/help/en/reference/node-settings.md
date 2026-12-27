---
title: Node settings
summary: The settings of the account, command, state and response nodes.
order: 3
revision: 1
related: start/install-nodes, state/acknowledge
---

The package `node-red-contrib-alexa-smart-home` adds four nodes. This page describes version 0.4.68.

| Node | What it does | Settings |
|---|---|---|
| Account (configuration) | Signs in to the service | Username, Password, MQTT Hostname and Web API Hostname (leave as they are), Context Store (a memory-based store) |
| alexa-smart-home-v3 | Sends each command for a device into your flow | Account, Device, Auto Acknowledge |
| alexa-smart-home-v3-state | Reports a device's state | Account, Device |
| alexa-smart-home-v3-resp | Answers a command when Auto Acknowledge is off | none |

- Add your account once and use it in every flow.
- Use one command node and one state node per device.
- After you add a device on this site, use the refresh button next to the **Device** list to see it.
- Each node shows **connected** or **disconnected** underneath.
