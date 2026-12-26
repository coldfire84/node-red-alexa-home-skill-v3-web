---
title: "Låse, scener og medier"
summary: Lås og lås op, kør scener, og styr tv'er og receivere.
order: 7
source: 1
related: devices/rooms-and-pin, devices/types, reference/messages
---

## Scener {#scenes}

**Enhedstype:** Aktivitet/scene. **Grænseflade:** Scene. Én sætning starter flere ting på én gang.

```say
"Alexa, turn on Movie Night"
"Hey Google, aktivér Movie Night"
```

```flow scenes
```

Kommandoen er `Activate` med `msg.payload` `"ON"`. Scener har ingen status: forbind dem ikke til en status-node.

## Låse {#locks}

**Enhedstype:** Smartlås. **Grænseflade:** Lås. Kommandoerne er `Lock` og `Unlock`, med den samme tekst i `msg.payload`. Meld `{ "lock": "LOCKED" }` eller `"UNLOCKED"` som status.

Google kræver en pinkode til låse: se [rum og pinkoder](/help/devices/rooms-and-pin). Låse findes ikke i alle de lande, hvor Alexa findes.

## Tv'er og receivere {#media}

**Enhedstype:** Multimedie eller Højttaler. Vælg de grænseflader, din enhed har:

| Grænseflade | msg.command | msg.payload |
|---|---|---|
| Indgang | `SelectInput` | `HDMI1` til `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Kanal | `ChangeChannel` | nummeret eller navnet, som tekst: `"101"`, `"BBC 1"` |
| Afspilning | `Play`, `Pause`, `Stop`, `Next` og andre | det samme som msg.command |
| Højttaler | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` eller `-10`, `"ON"` eller `"OFF"` |

Indgang, kanal, afspilning og lydløs virker kun med Alexa; Google kan indstille og ændre lydstyrken.
