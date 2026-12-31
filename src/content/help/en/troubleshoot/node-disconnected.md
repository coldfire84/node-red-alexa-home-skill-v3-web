---
title: The node says disconnected
summary: When Node-RED cannot connect to the service.
order: 6
revision: 3
related: start/install-nodes, troubleshoot/linking-fails
---

The Node-RED nodes connect to the service with your username and password, over an encrypted connection.

1. **Verified account?** The nodes cannot connect until your email address is verified.
2. **Username and password:** double-click the node, open your account with the pencil button, and choose **Check account**. It tells you whether the username and password work, and how many devices the account has. If you changed your password on this site, enter the new one here.
3. **Hostnames:** **MQTT Hostname** and **Web API Hostname** should be left as they are.
4. **Network:** Node-RED needs to reach the internet on port 8883 (MQTT over TLS) and port 443 (HTTPS). Version 0.5.0 of the nodes uses only port 8883 and checks the server's certificate. If port 8883 is blocked, the nodes cannot connect. Older versions fell back to port 1883 without encryption, and 0.5.0 never does.
5. **Versions:** version 0.5.0 of the nodes needs Node-RED 4.1 or later and Node.js 22.9 or later. With older versions of Node-RED or Node.js, stay on version 0.4 of the nodes.
6. **Check your password:** open [/api/v1/devices](/api/v1/devices) in your browser and sign in with your username and password. You should see a page of text about your devices. If you get an error, [reset your password](/lost-password).

If the service refuses the connection, the node shows the reason underneath, for example "refused: not authorized". The Node-RED log shows what the nodes are doing, including their version when they connect. See [asking for help](/help/troubleshoot/asking-for-help).
