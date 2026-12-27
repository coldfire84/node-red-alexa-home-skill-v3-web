---
title: "Slēdzenes, ainas un multivide"
summary: Aizslēdziet un atslēdziet, palaidiet ainas un vadiet televizorus un uztvērējus.
order: 7
source: 1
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

Komanda ir `Activate` ar `msg.payload` `"ON"`. Ainām nav stāvokļa: nesavienojiet tās ar stāvokļa mezglu.

## Slēdzenes {#locks}

**Ierīces veids:** Viedā slēdzene. **Saskarne:** Slēdzene. Komandas ir `Lock` un `Unlock`, un `msg.payload` ir tas pats teksts. Kā stāvokli ziņojiet `{ "lock": "LOCKED" }` vai `"UNLOCKED"`.

Google slēdzenēm vajadzīgs PIN: skatiet [telpas un PIN kodi](/help/devices/rooms-and-pin). Slēdzenes nav pieejamas visās Alexa valstīs.

## Televizori un uztvērēji {#media}

**Ierīces veids:** Multivide vai Skaļrunis. Izvēlieties saskarnes, kas ir jūsu ierīcei:

| Saskarne | msg.command | msg.payload |
|---|---|---|
| Ievade | `SelectInput` | no `HDMI1` līdz `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Kanāls | `ChangeChannel` | numurs vai nosaukums kā teksts: `"101"`, `"BBC 1"` |
| Atskaņošana | `Play`, `Pause`, `Stop`, `Next` un citas | tas pats, kas msg.command |
| Skaļrunis | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` vai `-10`, `"ON"` vai `"OFF"` |

Ievade, kanāls, atskaņošana un skaņas izslēgšana darbojas tikai ar Alexa; Google var iestatīt un mainīt skaļumu.
