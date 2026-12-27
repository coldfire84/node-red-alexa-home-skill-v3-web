---
title: "Lukot, tilanteet ja media"
summary: Lukitse ja avaa, käynnistä tilanteita ja ohjaa televisioita ja vahvistimia.
order: 7
source: 1
related: devices/rooms-and-pin, devices/types, reference/messages
---

## Tilanteet {#scenes}

**Laitetyyppi:** Toiminto / tilanne. **Rajapinta:** Tilanne. Yksi lause käynnistää monta asiaa kerralla.

```say
"Alexa, turn on Movie Night"
"Hey Google, activate Movie Night"
```

```flow scenes
```

Komento on `Activate`, ja `msg.payload` on `"ON"`. Tilanteilla ei ole tilaa: älä kytke niitä tilasolmuun.

## Lukot {#locks}

**Laitetyyppi:** Älylukko. **Rajapinta:** Lukko. Komennot ovat `Lock` ja `Unlock`, ja `msg.payload` sisältää saman tekstin. Raportoi tilana `{ "lock": "LOCKED" }` tai `"UNLOCKED"`.

Google vaatii lukoille PIN-koodin: katso [huoneet ja PIN-koodit](/help/devices/rooms-and-pin). Lukot eivät ole käytettävissä kaikissa Alexan maissa.

## Televisiot ja vahvistimet {#media}

**Laitetyyppi:** Multimedia tai Kaiutin. Valitse rajapinnat, jotka laitteessasi on:

| Rajapinta | msg.command | msg.payload |
|---|---|---|
| Tulolähde | `SelectInput` | `HDMI1`–`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Kanava | `ChangeChannel` | numero tai nimi tekstinä: `"101"`, `"BBC 1"` |
| Toisto | `Play`, `Pause`, `Stop`, `Next` ja muut | sama kuin msg.command |
| Kaiutin | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` tai `-10`, `"ON"` tai `"OFF"` |

Tulolähde, kanava, toisto ja mykistys toimivat vain Alexan kanssa; Google voi asettaa ja muuttaa äänenvoimakkuutta.
