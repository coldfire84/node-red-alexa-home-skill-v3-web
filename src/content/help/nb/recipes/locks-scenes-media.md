---
title: "Låser, scener og medier"
summary: Lås og lås opp, kjør scener, og styr TV-er og receivere.
order: 7
source: 1
related: devices/rooms-and-pin, devices/types, reference/messages
---

## Scener {#scenes}

**Enhetstype:** Aktivitet/scene. **Grensesnitt:** Scene. Én setning starter flere ting samtidig.

```say
"Alexa, turn on Movie Night"
"Hey Google, aktiver Movie Night"
```

```flow scenes
```

Kommandoen er `Activate` med `msg.payload` `"ON"`. Scener har ingen status: ikke koble dem til en statusnode.

## Låser {#locks}

**Enhetstype:** Smartlås. **Grensesnitt:** Lås. Kommandoene er `Lock` og `Unlock`, med samme tekst i `msg.payload`. Rapporter `{ "lock": "LOCKED" }` eller `"UNLOCKED"` som status.

Google krever en PIN-kode for låser: se [rom og PIN-koder](/help/devices/rooms-and-pin). Låser er ikke tilgjengelige i alle land der Alexa finnes.

## TV-er og receivere {#media}

**Enhetstype:** Multimedier eller Høyttaler. Velg grensesnittene enheten din har:

| Grensesnitt | msg.command | msg.payload |
|---|---|---|
| Inngang | `SelectInput` | `HDMI1` til `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Kanal | `ChangeChannel` | nummeret eller navnet, som tekst: `"101"`, `"BBC 1"` |
| Avspilling | `Play`, `Pause`, `Stop`, `Next` med flere | det samme som msg.command |
| Høyttaler | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` eller `-10`, `"ON"` eller `"OFF"` |

Inngang, kanal, avspilling og lyd av fungerer bare med Alexa; Google kan stille inn og endre volumet.
