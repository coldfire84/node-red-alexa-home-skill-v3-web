---
title: Add your first device
summary: Describe a device so Alexa and Google know what it can do.
order: 3
step: 2
revision: 2
contexts: devices, device-form
---

A device on this site is a description of its name, what kind of device it is and what it can do. The real device stays in your home and is controlled by your Node-RED flow.

1. Open **My Devices** in the menu at the top of the page and choose **Add device**.
2. **Name**: what you will say, for example *Lounge Lamp*. Use letters, numbers, spaces and apostrophes only ([naming devices](/help/devices/naming)).
3. **Description**: a short note for yourself, for example *Lamp by the sofa*. Alexa shows it in its app.
4. **Device type**: choose the closest match, for example **Light / bulb** or **Smart plug / socket**. Each type shows which assistants support it.
5. **Interfaces**: what you want to control. For a simple lamp choose **Power**; add **Brightness** if it dims.
6. Leave **Report state** off for now. You can turn it on later, when your flow sends the device's state.
7. Choose **Save**.

```tip
Not sure which type to choose? [Device types](/help/devices/types) lists what each type does in Alexa and Google.
```

## Check it worked {#check}

The device appears in your list on **My Devices**. Once Alexa or Google is linked, new and changed devices are sent to them automatically within a few seconds.
