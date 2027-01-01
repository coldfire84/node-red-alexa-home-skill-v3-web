---
title: "Låse, scener og medier"
summary: Lås og lås op, kør scener, og styr tv'er og receivere.
order: 7
source: 4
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

Kommandoen er `Activate` med `msg.payload` `"ON"`. Scener har ingen status: en status-node ignorerer dem.

### Sluk en scene {#scene-off}

Sæt hak i **Kan slukkes** under Aktivitet/scene, så man kan bede Alexa eller Google om at slukke scenen. Dit flow får så `Deactivate` med `msg.payload` `"OFF"`. Dit flow bestemmer, hvad sluk betyder, for eksempel at sætte lyset tilbage, som det var. Det kræver version 0.5.0 af Node-RED-noderne.

## Låse {#locks}

**Enhedstype:** Smartlås. **Grænseflade:** Lås. Kommandoerne er `Lock` og `Unlock`, med den samme tekst i `msg.payload`. Meld `{ "lock": "LOCKED" }` eller `"UNLOCKED"` som status.

Google kræver en pinkode til låse: se [rum og pinkoder](/help/devices/rooms-and-pin). Låse findes ikke i alle de lande, hvor Alexa findes.

## Tv'er og receivere {#media}

**Enhedstype:** Multimedie eller Højttaler. Vælg de grænseflader, din enhed har:

| Grænseflade | msg.command | msg.payload |
|---|---|---|
| Indgang | `SelectInput` | `HDMI1` til `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Kanal | `ChangeChannel`, `SkipChannels` | nummeret eller navnet, som tekst: `"101"`, `"BBC 1"`; for `SkipChannels`, hvor mange kanaler der skal skiftes: `1`, `-1` |
| Afspilning | `Play`, `Pause`, `Stop`, `Next` og andre | det samme som msg.command |
| Højttaler | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` eller `-10`, `"ON"` eller `"OFF"` |

Indgang, kanal, lydstyrke og lydløs virker med Alexa og Google. Google skifter kanal efter nummer. Afspilning virker kun med Alexa.

Højttaler (simpel) har ingen `SetVolume`. Alexa og Google skruer op eller ned i trin. Google kan også slå lyden fra, med version 0.5.0 af Node-RED-noderne.

### Indgange {#inputs}

| Sig | msg.payload |
|---|---|
| »HDMI 1« til »HDMI 4« | `HDMI1` til `HDMI4` |
| »Phono« (Google også »record player«) | `phono` |
| »Aux 1« (Google også »audio 1«) | `audio1` |
| »Aux 2« (Google også »audio 2«) | `audio2` |
| »Media player« (Google også »Chromecast«) | `chromecast` |

Google får kun disse navne på engelsk. Meld indgangen som status med den samme værdi, for eksempel `{ "input": "HDMI1" }`.
