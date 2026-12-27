---
title: "Locks, scenes and media"
summary: Lock and unlock, run scenes, and control TVs and receivers.
order: 7
revision: 1
related: devices/rooms-and-pin, devices/types, reference/messages
---

## Scenes {#scenes}

**Device type:** Activity / scene. **Interface:** Scene. One phrase starts several things at once.

```say
"Alexa, turn on Movie Night"
"Hey Google, activate Movie Night"
```

```flow scenes
```

The command is `Activate` with `msg.payload` `"ON"`. Scenes have no state: do not wire them to a state node.

## Locks {#locks}

**Device type:** Smart lock. **Interface:** Lock. The commands are `Lock` and `Unlock`, with the same text in `msg.payload`. Report `{ "lock": "LOCKED" }` or `"UNLOCKED"` as state.

Google needs a PIN for locks: see [rooms and PIN codes](/help/devices/rooms-and-pin). Locks are not available in every Alexa country.

## TVs and receivers {#media}

**Device type:** Multimedia or Speaker. Choose the interfaces your device has:

| Interface | msg.command | msg.payload |
|---|---|---|
| Input | `SelectInput` | `HDMI1` to `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Channel | `ChangeChannel` | the number or name, as text: `"101"`, `"BBC 1"` |
| Playback | `Play`, `Pause`, `Stop`, `Next` and others | the same as msg.command |
| Speaker | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` or `-10`, `"ON"` or `"OFF"` |

Input, channel, playback and mute work with Alexa only; Google can set and change the volume.
