---
title: Serrature, scene e multimedia
summary: Blocca e sblocca, avvia scene e controlla TV e sintoamplificatori.
order: 7
source: 1
related: devices/rooms-and-pin, devices/types, reference/messages
---

## Scene {#scenes}

**Tipo di dispositivo:** Attività/ scena. **Interfaccia:** Scena. Una frase avvia più cose insieme.

```say
"Alexa, attiva Serata film"
"Hey Google, attiva Serata film"
```

```flow scenes
```

Il comando è `Activate` con `msg.payload` `"ON"`. Le scene non hanno uno stato: non collegarle a un nodo di stato.

## Serrature {#locks}

**Tipo di dispositivo:** Serratura smart. **Interfaccia:** Serratura. I comandi sono `Lock` e `Unlock`, con lo stesso testo in `msg.payload`. Segnala `{ "lock": "LOCKED" }` o `"UNLOCKED"` come stato.

Google richiede un PIN per le serrature: consulta [Stanze e codici PIN](/help/devices/rooms-and-pin). Le serrature non sono disponibili in tutti i paesi di Alexa.

## TV e sintoamplificatori {#media}

**Tipo di dispositivo:** Dispositivo multimediale o Altoparlante. Scegli le interfacce che ha il tuo dispositivo:

| Interfaccia | msg.command | msg.payload |
|---|---|---|
| Ingresso | `SelectInput` | da `HDMI1` a `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Canale | `ChangeChannel` | il numero o il nome, come testo: `"101"`, `"BBC 1"` |
| Riproduzione | `Play`, `Pause`, `Stop`, `Next` e altri | uguale a msg.command |
| Altoparlante | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` o `-10`, `"ON"` o `"OFF"` |

Ingresso, canale, riproduzione e disattivazione dell'audio funzionano solo con Alexa; Google può impostare e modificare il volume.
