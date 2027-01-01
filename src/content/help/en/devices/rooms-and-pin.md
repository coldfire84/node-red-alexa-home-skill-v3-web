---
title: Rooms and PIN codes (Google)
summary: Suggest a room to Google Home, and ask for a PIN before Google unlocks a door.
order: 4
revision: 2
contexts: device-form
related: devices/types, start/connect-google
---

## Room hint {#room}

**Google room hint** in the device form suggests a room, such as *Kitchen*, when Google Home adds the device. You can still move the device to another room in the Google Home app. Alexa does not use it: put the device in a group in the Alexa app instead.

## PIN codes {#pin}

Turn on **Google Home 2FA** and set a PIN to make Google ask for it before it runs a command on the device. A lock you control with Google must have a PIN.

- Google asks "What is your security code?" and you say the PIN.
- Alexa does not use this PIN. Set up voice codes for locks in the Alexa app.
- The PIN stays on this site: it is not sent to Google or to Node-RED. The site checks it when Google asks for a command.
- The PIN has 4 to 8 digits. A PIN set before this rule still works until you change it.
- After 5 wrong PINs for a lock in 15 minutes, or 20 on your account in a day, Google pauses commands that need the PIN. My Devices says when they work again. A new PIN for the lock ends its pause at once.
