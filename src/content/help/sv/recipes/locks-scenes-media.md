---
title: "Lås, scener och media"
summary: Lås och lås upp, kör scener och styr tv-apparater och receivrar.
order: 7
source: 1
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

Kommandot är `Activate` med `msg.payload` `"ON"`. Scener har ingen status: koppla dem inte till en statusnod.

## Lås {#locks}

**Enhetstyp:** Smart lås. **Gränssnitt:** Lås. Kommandona är `Lock` och `Unlock`, med samma text i `msg.payload`. Rapportera `{ "lock": "LOCKED" }` eller `"UNLOCKED"` som status.

Google kräver en pinkod för lås: se [rum och pinkoder](/help/devices/rooms-and-pin). Lås finns inte i alla länder där Alexa finns.

## Tv-apparater och receivrar {#media}

**Enhetstyp:** Multimediaenhet eller Högtalare. Välj de gränssnitt som din enhet har:

| Gränssnitt | msg.command | msg.payload |
|---|---|---|
| Ingång | `SelectInput` | `HDMI1` till `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Kanal | `ChangeChannel` | numret eller namnet, som text: `"101"`, `"BBC 1"` |
| Uppspelning | `Play`, `Pause`, `Stop`, `Next` med flera | samma som msg.command |
| Högtalare | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` eller `-10`, `"ON"` eller `"OFF"` |

Ingång, kanal, uppspelning och ljud av fungerar bara med Alexa; Google kan ställa in och ändra volymen.
