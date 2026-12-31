---
title: Install the Node-RED nodes
summary: Add the nodes to Node-RED and sign in with your account.
order: 4
step: 3
revision: 2
contexts: linking
---

## Install {#install}

1. In Node-RED, open the main menu (the three lines at the top right) and choose **Manage palette**.
2. Open the **Install** tab and search for `node-red-contrib-alexa-smart-home`.
3. Choose **Install**. The nodes appear in the palette in the **alexa** group.

![The Node-RED palette, searching for the nodes and installing them](/static/help/install-nodes.webp)

## Sign in {#sign-in}

1. Drag an **alexa-smart-home-v3** node onto your workspace and double-click it.
2. Next to **Account**, choose the pencil button to add an account.
3. Enter your username [[username]] and your password for this site, then choose **Add**.
4. Choose your device from the **Device** list. If you added it a moment ago, use the refresh button next to the list.
5. Choose **Done**, then **Deploy**.

![The account settings of the node, with the username and password fields](/static/help/account-config.webp)

```tip
Leave **MQTT Hostname** and **Web API Hostname** as they are. You add your account once and use it in every flow.
```

## Check it worked {#check}

Under the node you see a green dot and **connected**. If it says **disconnected**, see [The node says disconnected](/help/troubleshoot/node-disconnected).

## Update {#update}

1. In Node-RED, open the main menu and choose **Manage palette**.
2. On the **Nodes** tab, find `node-red-contrib-alexa-smart-home` and choose **update to** with the new version number.
3. Restart Node-RED when it asks you to. The new version runs after the restart.

Once Node-RED reconnects, **My Devices** shows the new version under **Add-in**.
