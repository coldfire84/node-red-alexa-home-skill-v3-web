---
title: "Locks, scenes and media"
summary: Lock and unlock, run scenes, and control TVs and receivers.
order: 7
revision: 4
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

The command is `Activate` with `msg.payload` `"ON"`. Scenes have no state: a state node ignores them.

### Turning a scene off {#scene-off}

Tick **Can be turned off** under Activity / scene to let people say "turn off" to the scene, to Alexa or Google. Your flow then gets `Deactivate` with `msg.payload` `"OFF"`. Your flow decides what off means, such as putting the lights back as they were. It needs version 0.5.0 of the Node-RED nodes.

## Locks {#locks}

**Device type:** Smart lock. **Interface:** Lock. The commands are `Lock` and `Unlock`, with the same text in `msg.payload`. Report `{ "lock": "LOCKED" }` or `"UNLOCKED"` as state.

Google needs a PIN for locks: see [rooms and PIN codes](/help/devices/rooms-and-pin). Locks are not available in every Alexa country.

## TVs and receivers {#media}

**Device type:** Multimedia or Speaker. Choose the interfaces your device has:

| Interface | msg.command | msg.payload |
|---|---|---|
| Input | `SelectInput` | `HDMI1` to `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Channel | `ChangeChannel`, `SkipChannels` | the number or name, as text: `"101"`, `"BBC 1"`; for `SkipChannels`, how many channels to move: `1`, `-1` |
| Playback | `Play`, `Pause`, `Stop`, `Next` and others | the same as msg.command |
| Speaker | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` or `-10`, `"ON"` or `"OFF"` |

Input, channel, volume and mute work with Alexa and Google. Google changes channels by number. Playback works with Alexa only.

Speaker (basic) has no `SetVolume`. Alexa and Google turn it up or down in steps. Google also mutes it, with version 0.5.0 of the Node-RED nodes.

### Inputs {#inputs}

| Say | msg.payload |
|---|---|
| "HDMI 1" to "HDMI 4" | `HDMI1` to `HDMI4` |
| "Phono" (Google also "record player") | `phono` |
| "Aux 1" (Google also "audio 1") | `audio1` |
| "Aux 2" (Google also "audio 2") | `audio2` |
| "Media player" (Google also "Chromecast") | `chromecast` |

Google gets these names in English only. Report the input as state with the same value, such as `{ "input": "HDMI1" }`.
