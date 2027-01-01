---
title: "Lukot, tilanteet ja media"
summary: Lukitse ja avaa, käynnistä tilanteita ja ohjaa televisioita ja vahvistimia.
order: 7
source: 4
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

Komento on `Activate`, ja `msg.payload` on `"ON"`. Tilanteilla ei ole tilaa: tilasolmu ohittaa ne.

### Tilanteen sammuttaminen {#scene-off}

Valitse **Voi sammuttaa** kohdassa Toiminto / tilanne, jotta tilanteelle voi sanoa "turn off" Alexalle tai Googlelle. Työnkulkusi saa silloin komennon `Deactivate`, ja `msg.payload` on `"OFF"`. Työnkulkusi päättää, mitä sammuttaminen tarkoittaa, esimerkiksi valojen palauttamista ennalleen. Se vaatii Node-RED-solmujen version 0.5.0.

## Lukot {#locks}

**Laitetyyppi:** Älylukko. **Rajapinta:** Lukko. Komennot ovat `Lock` ja `Unlock`, ja `msg.payload` sisältää saman tekstin. Raportoi tilana `{ "lock": "LOCKED" }` tai `"UNLOCKED"`.

Google vaatii lukoille PIN-koodin: katso [huoneet ja PIN-koodit](/help/devices/rooms-and-pin). Lukot eivät ole käytettävissä kaikissa Alexan maissa.

## Televisiot ja vahvistimet {#media}

**Laitetyyppi:** Multimedia tai Kaiutin. Valitse rajapinnat, jotka laitteessasi on:

| Rajapinta | msg.command | msg.payload |
|---|---|---|
| Tulolähde | `SelectInput` | `HDMI1`–`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Kanava | `ChangeChannel`, `SkipChannels` | numero tai nimi tekstinä: `"101"`, `"BBC 1"`; `SkipChannels`-komennolla montako kanavaa siirrytään: `1`, `-1` |
| Toisto | `Play`, `Pause`, `Stop`, `Next` ja muut | sama kuin msg.command |
| Kaiutin | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` tai `-10`, `"ON"` tai `"OFF"` |

Tulolähde, kanava, äänenvoimakkuus ja mykistys toimivat Alexan ja Googlen kanssa. Google vaihtaa kanavia numerolla. Toisto toimii vain Alexan kanssa.

Kaiutin (perus) -rajapinnalla ei ole komentoa `SetVolume`. Alexa ja Google nostavat tai laskevat äänenvoimakkuutta askelin. Google myös mykistää sen, kun käytössä on Node-RED-solmujen versio 0.5.0.

### Tulolähteet {#inputs}

| Sano | msg.payload |
|---|---|
| "HDMI 1"–"HDMI 4" | `HDMI1`–`HDMI4` |
| "Phono" (Googlella myös "record player") | `phono` |
| "Aux 1" (Googlella myös "audio 1") | `audio1` |
| "Aux 2" (Googlella myös "audio 2") | `audio2` |
| "Media player" (Googlella myös "Chromecast") | `chromecast` |

Google saa nämä nimet vain englanniksi. Raportoi tulolähde tilana samalla arvolla, esimerkiksi `{ "input": "HDMI1" }`.
