---
title: "Plugs and switches: on and off"
summary: Control a smart plug or switch, and keep the apps right when someone presses its button.
order: 3
revision: 1
related: state/report-state, guides/mqtt-tasmota
device: PowerController
---

**Device type:** Smart plug / socket or Smart switch. **Interface:** Power. Works with Alexa and Google. Turn on **Report state** for the device.

## What you can say {#say}

```say
"Alexa, turn off [[device]]"
"Hey Google, turn on [[device]]"
```

## The flow {#flow}

The top row sends commands to the plug. The bottom row listens to the plug's own reports, so when someone presses the button on the plug, Alexa and Google show the new state too. This is called an out-of-band update.

```flow plugs
```

## Import it {#import}

1. Choose **Copy flow**, then in Node-RED open the main menu and choose **Import**. Paste and choose **Import**.
2. Double-click each **alexa-smart-home-v3** node (and its state node), choose your account and your device, then choose **Done**.
3. Choose your MQTT broker in both MQTT nodes. The flow uses the Tasmota topic [[topic]], made from your device's name. If your plug uses another topic, change it in the function and in the **mqtt in** node.
4. Choose **Deploy**. Under the device's node you see **connected**.

## What arrives in your flow {#messages}

| You say | msg.command | msg.payload |
|---|---|---|
| "turn on" | `TurnOn` | `"ON"` |
| "turn off" | `TurnOff` | `"OFF"` |
