---
title: "Lås, scener och media"
summary: Lås och lås upp, kör scener och styr tv-apparater och receivrar.
order: 7
source: 4
related: devices/rooms-and-pin, devices/types, reference/messages
---

## Scener {#scenes}

**Enhetstyp:** Aktivitet/scen. **Gränssnitt:** Scen. En fras startar flera saker på en gång.

```say
"Alexa, turn on Movie Night"
"Hey Google, aktivera Movie Night"
```

```flow scenes
```

Kommandot är `Activate` med `msg.payload` `"ON"`. Scener har ingen status: en statusnod ignorerar dem.

### Stänga av en scen {#scene-off}

Kryssa i **Kan stängas av** under Aktivitet/scen, så kan man be Alexa eller Google stänga av scenen. Ditt flöde får då `Deactivate` med `msg.payload` `"OFF"`. Ditt flöde bestämmer vad av betyder, till exempel att ställa tillbaka lamporna som de var. Det kräver version 0.5.0 av Node-RED-noderna.

## Lås {#locks}

**Enhetstyp:** Smart lås. **Gränssnitt:** Lås. Kommandona är `Lock` och `Unlock`, med samma text i `msg.payload`. Rapportera `{ "lock": "LOCKED" }` eller `"UNLOCKED"` som status.

Google kräver en pinkod för lås: se [rum och pinkoder](/help/devices/rooms-and-pin). Lås finns inte i alla länder där Alexa finns.

## Tv-apparater och receivrar {#media}

**Enhetstyp:** Multimediaenhet eller Högtalare. Välj de gränssnitt som din enhet har:

| Gränssnitt | msg.command | msg.payload |
|---|---|---|
| Ingång | `SelectInput` | `HDMI1` till `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Kanal | `ChangeChannel`, `SkipChannels` | numret eller namnet, som text: `"101"`, `"BBC 1"`; för `SkipChannels`, hur många kanaler som ska bytas: `1`, `-1` |
| Uppspelning | `Play`, `Pause`, `Stop`, `Next` med flera | samma som msg.command |
| Högtalare | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` eller `-10`, `"ON"` eller `"OFF"` |

Ingång, kanal, volym och ljud av fungerar med Alexa och Google. Google byter kanal efter nummer. Uppspelning fungerar bara med Alexa.

Högtalare (enkel) har ingen `SetVolume`. Alexa och Google höjer eller sänker den i steg. Google kan också stänga av ljudet, med version 0.5.0 av Node-RED-noderna.

### Ingångar {#inputs}

| Säg | msg.payload |
|---|---|
| ”HDMI 1” till ”HDMI 4” | `HDMI1` till `HDMI4` |
| ”Phono” (Google även ”record player”) | `phono` |
| ”Aux 1” (Google även ”audio 1”) | `audio1` |
| ”Aux 2” (Google även ”audio 2”) | `audio2` |
| ”Media player” (Google även ”Chromecast”) | `chromecast` |

Google får bara de här namnen på engelska. Rapportera ingången som status med samma värde, till exempel `{ "input": "HDMI1" }`.
