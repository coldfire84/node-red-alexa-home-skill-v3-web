---
title: Your first flow
summary: See a voice command arrive in Node-RED, without any smart devices.
order: 7
device: PowerController
step: 5
revision: 1
---

This flow shows each command in the Node-RED debug sidebar, so you can test everything before you connect real devices.

```flow first-flow
```

## Import it {#import}

1. Choose **Copy flow** above.
2. In Node-RED, open the main menu and choose **Import**.
3. Paste the flow and choose **Import**, then click on your workspace to place it.
4. Double-click the **alexa-smart-home-v3** node, choose your account and your device, then choose **Done**.
5. Choose **Deploy**.

## Try it {#try}

1. Open the debug sidebar in Node-RED (the bug icon at the top right).
2. Say "Alexa, turn on [[device]]" or "Hey Google, turn on [[device]]".
3. A message appears in the sidebar with `msg.command` set to `TurnOn` and `msg.payload` set to `"ON"`.

```check
You have a working voice command. Next, replace the debug node with something that controls a real device: the [flow recipes](/help/recipes) show how.
```

If nothing arrives, see [Alexa says the device is not responding](/help/troubleshoot/not-responding).
