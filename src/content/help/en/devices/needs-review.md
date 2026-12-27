---
title: "Needs review": what it means and how to fix it
summary: Devices saved before the current checks may need a change. This page lists each issue and its fix.
order: 3
revision: 1
contexts: needs-review-chip
related: devices/naming, troubleshoot/missing-device
---

A **Needs review** chip next to a device in **My Devices** means the device was saved before the site checked devices the way it does now. Most such devices keep working. Some issues keep a device out of Alexa until you fix them.

Choose the chip to open the device's form at its list of issues. You can save other changes and fix the issues when you are ready.

## Name {#friendlyName}

**Effect:** a name with punctuation other than apostrophes (for example *Light #2*) may not reach Alexa at all, so the device is missing from the Alexa app.

**Fix:** rename it using letters, numbers, spaces and apostrophes only. Then use the new name with Alexa and update any routines. See [naming devices](/help/devices/naming).

## Description {#description}

**Effect:** Alexa needs a description of 1 to 128 characters. Until you fix it, Alexa gets a shortened description, or "Device controlled by Node-RED" when there is none.

**Fix:** enter a short description, such as *Lamp by the sofa*.

## Device type {#displayCategories}

**Effect:** until you fix it, Alexa is told the device is **Advanced / other**, a type Google does not support.

**Fix:** choose the closest type from the list.

## Interfaces {#capabilities}

**Effect:** an interface the site does not know does nothing; a device needs at least one it knows.

**Fix:** choose at least one interface from the list.

## Thermostat modes {#thermostatModes}

**Effect:** until it has Heat or Cool, Alexa is told the thermostat has Heat.

**Fix:** tick Heat, Cool or both.

## Temperature scale {#temperatureScale}

**Effect:** until a scale is set, Alexa and Google are told Celsius.

**Fix:** choose Celsius or Fahrenheit.

## Temperature range {#temperatureRange}

**Effect:** Alexa and Google use this range to refuse settings outside it, so a minimum above the maximum stops it working.

**Fix:** enter a minimum below the maximum, or leave both empty.

## Colour temperature range {#colorTemperatureRange}

**Effect:** the range tells Alexa and Google which shades of white the light can show. Alexa's shades run from 2200 (warm white) to 7000 (cool white).

**Fix:** enter whole numbers from 1000 to 10000, minimum below maximum.

## Check it worked {#check}

After you save, the chip disappears and the device is sent to Alexa and Google again within a few seconds.
