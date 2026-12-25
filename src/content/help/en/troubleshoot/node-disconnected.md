---
title: The node says disconnected
summary: When Node-RED cannot connect to the service.
order: 6
revision: 1
related: start/install-nodes, troubleshoot/linking-fails
---

The Node-RED nodes connect to the service with your username and password, over an encrypted connection.

1. **Verified account?** The nodes cannot connect until your email address is verified.
2. **Username and password:** double-click the node, open your account with the pencil button, and enter them again. If you changed your password on this site, enter the new one here.
3. **Hostnames:** **MQTT Hostname** and **Web API Hostname** should be left as they are.
4. **Network:** Node-RED needs to reach the internet on port 8883 (MQTT over TLS) and port 443 (HTTPS). If port 8883 is blocked, version 0.4.68 of the nodes falls back to port 1883 without encryption; to keep the connection encrypted, allow 8883 and block 1883.
5. **Check your password:** open [/api/v1/devices](/api/v1/devices) in your browser and sign in with your username and password. You should see a page of text about your devices. If you get an error, [reset your password](/lost-password).

The Node-RED log shows what the nodes are doing, including their version: see [asking for help](/help/troubleshoot/asking-for-help).
