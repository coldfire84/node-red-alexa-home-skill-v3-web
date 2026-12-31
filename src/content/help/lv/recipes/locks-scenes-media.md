---
title: "Slēdzenes, ainas un multivide"
summary: Aizslēdziet un atslēdziet, palaidiet ainas un vadiet televizorus un uztvērējus.
order: 7
source: 2
related: devices/rooms-and-pin, devices/types, reference/messages
---

## Ainas {#scenes}

**Ierīces veids:** Darbība/ aina. **Saskarne:** Aina. Viena frāze vienlaikus palaiž vairākas lietas.

```say
"Alexa, turn on Movie Night"
"Hey Google, activate Movie Night"
```

```flow scenes
```

Komanda ir `Activate` ar `msg.payload` `"ON"`. Ainām nav stāvokļa: stāvokļa mezgls tās ignorē.

## Slēdzenes {#locks}

**Ierīces veids:** Viedā slēdzene. **Saskarne:** Slēdzene. Komandas ir `Lock` un `Unlock`, un `msg.payload` ir tas pats teksts. Kā stāvokli ziņojiet `{ "lock": "LOCKED" }` vai `"UNLOCKED"`.

Google slēdzenēm vajadzīgs PIN: skatiet [telpas un PIN kodi](/help/devices/rooms-and-pin). Slēdzenes nav pieejamas visās Alexa valstīs.

## Televizori un uztvērēji {#media}

**Ierīces veids:** Multivide vai Skaļrunis. Izvēlieties saskarnes, kas ir jūsu ierīcei:

| Saskarne | msg.command | msg.payload |
|---|---|---|
| Ievade | `SelectInput` | no `HDMI1` līdz `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Kanāls | `ChangeChannel`, `SkipChannels` | numurs vai nosaukums kā teksts: `"101"`, `"BBC 1"`; `SkipChannels` – par cik kanāliem pārslēgties: `1`, `-1` |
| Atskaņošana | `Play`, `Pause`, `Stop`, `Next` un citas | tas pats, kas msg.command |
| Skaļrunis | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` vai `-10`, `"ON"` vai `"OFF"` |

Ievade, kanāls, skaļums un skaņas izslēgšana darbojas ar Alexa un Google. Google pārslēdz kanālus pēc numura. Atskaņošana darbojas tikai ar Alexa.

Skaļrunim (vienkāršam) nav `SetVolume`. Alexa to palielina vai samazina soļos, parasti par 10, ja nepasakāt, par cik.

### Ievades {#inputs}

| Sakiet | msg.payload |
|---|---|
| no "HDMI 1" līdz "HDMI 4" | no `HDMI1` līdz `HDMI4` |
| "Phono" (Google arī "record player") | `phono` |
| "Aux 1" (Google arī "audio 1") | `audio1` |
| "Aux 2" (Google arī "audio 2") | `audio2` |
| "Media player" (Google arī "Chromecast") | `chromecast` |

Google šos nosaukumus saņem tikai angļu valodā. Ziņojiet ievadi kā stāvokli ar to pašu vērtību, piemēram, `{ "input": "HDMI1" }`.
