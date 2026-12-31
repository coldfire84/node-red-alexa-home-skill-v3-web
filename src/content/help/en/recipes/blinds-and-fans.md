---
title: "Blinds and fans"
summary: Open, close and position blinds; set fan speeds.
order: 5
revision: 2
related: devices/types, reference/messages
---

**Device type:** Interior blind or Exterior blind, or Fan. **Interface:** Range (and Power for a fan). Works with Alexa and Google.

For blinds, 0 is closed and 100 is open. For fans and other devices, the range is 0 to 10: low is 1, medium 5 and high 10.

## What you can say {#say}

```say
"Alexa, open [[device|Lounge Blind]]"
"Alexa, set [[device|Lounge Blind]] to 50"
"Hey Google, close [[device|Lounge Blind]]"
```

## The flow {#flow}

This flow is for a blind on a Tasmota shutter. It keeps the position, so "raise" and "lower" work, and reports the new position as state.

```flow blinds
```

## Import it {#import}

1. Choose **Copy flow**, then in Node-RED open the main menu and choose **Import**. Paste and choose **Import**.
2. Double-click each **alexa-smart-home-v3** node (and its state node), choose your account and your device, then choose **Done**.
3. Choose your MQTT broker in **Send to the blind**. The function sends to the Tasmota topic [[topic]], made from your device's name. If your blind uses another topic, change it in the function.
4. Choose **Deploy**. Under the device's node you see **connected**.

## What arrives in your flow {#messages}

| You say | msg.command | msg.payload |
|---|---|---|
| "open", "close", "set to 50" | `SetRangeValue` | `100`, `0`, `50` |
| "raise", "lower" (Alexa only) | `AdjustRangeValue` | `10` or `-10` |

## Fans {#fans}

With Google, a fan's speed arrives as text from `"S1"` to `"S10"`. Wired straight to the state node, it is reported as `rangeValue` 1 to 10. In state your flow builds, turn it into a number first. If the fan has the Power interface, report a fan that is off with `power`, not a speed of 0.
