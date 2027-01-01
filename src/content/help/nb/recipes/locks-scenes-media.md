---
title: "Låser, scener og medier"
summary: Lås og lås opp, kjør scener, og styr TV-er og receivere.
order: 7
source: 4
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

Kommandoen er `Activate` med `msg.payload` `"ON"`. Scener har ingen status: en statusnode ignorerer dem.

### Slå av en scene {#scene-off}

Kryss av for **Kan slås av** under Aktivitet/scene, så kan folk be Alexa eller Google slå av scenen. Flyten din får da `Deactivate` med `msg.payload` `"OFF"`. Flyten din bestemmer hva av betyr, for eksempel å sette lysene tilbake slik de var. Det krever versjon 0.5.0 av Node-RED-nodene.

## Låser {#locks}

**Enhetstype:** Smartlås. **Grensesnitt:** Lås. Kommandoene er `Lock` og `Unlock`, med samme tekst i `msg.payload`. Rapporter `{ "lock": "LOCKED" }` eller `"UNLOCKED"` som status.

Google krever en PIN-kode for låser: se [rom og PIN-koder](/help/devices/rooms-and-pin). Låser er ikke tilgjengelige i alle land der Alexa finnes.

## TV-er og receivere {#media}

**Enhetstype:** Multimedier eller Høyttaler. Velg grensesnittene enheten din har:

| Grensesnitt | msg.command | msg.payload |
|---|---|---|
| Inngang | `SelectInput` | `HDMI1` til `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Kanal | `ChangeChannel`, `SkipChannels` | nummeret eller navnet, som tekst: `"101"`, `"BBC 1"`; for `SkipChannels`, hvor mange kanaler det skal byttes: `1`, `-1` |
| Avspilling | `Play`, `Pause`, `Stop`, `Next` med flere | det samme som msg.command |
| Høyttaler | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` eller `-10`, `"ON"` eller `"OFF"` |

Inngang, kanal, volum og lyd av fungerer med Alexa og Google. Google bytter kanal etter nummer. Avspilling fungerer bare med Alexa.

Høyttaler (enkel) har ingen `SetVolume`. Alexa og Google skrur opp eller ned i trinn. Google kan også slå av lyden, med versjon 0.5.0 av Node-RED-nodene.

### Innganger {#inputs}

| Si | msg.payload |
|---|---|
| «HDMI 1» til «HDMI 4» | `HDMI1` til `HDMI4` |
| «Phono» (Google også «record player») | `phono` |
| «Aux 1» (Google også «audio 1») | `audio1` |
| «Aux 2» (Google også «audio 2») | `audio2` |
| «Media player» (Google også «Chromecast») | `chromecast` |

Google får bare disse navnene på engelsk. Rapporter inngangen som status med samme verdi, for eksempel `{ "input": "HDMI1" }`.
