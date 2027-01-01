---
title: Serrature, scene e multimedia
summary: Blocca e sblocca, avvia scene e controlla TV e sintoamplificatori.
order: 7
source: 4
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

Il comando è `Activate` con `msg.payload` `"ON"`. Le scene non hanno uno stato: un nodo di stato le ignora.

### Spegnere una scena {#scene-off}

Spunta **Si può spegnere** in Attività/ scena per poter dire "spegni" alla scena, ad Alexa o a Google. Il tuo flow riceve allora `Deactivate` con `msg.payload` `"OFF"`. È il tuo flow a decidere cosa vuol dire spegnere, ad esempio rimettere le luci com'erano. Richiede la versione 0.5.0 dei nodi Node-RED.

## Serrature {#locks}

**Tipo di dispositivo:** Serratura smart. **Interfaccia:** Serratura. I comandi sono `Lock` e `Unlock`, con lo stesso testo in `msg.payload`. Segnala `{ "lock": "LOCKED" }` o `"UNLOCKED"` come stato.

Google richiede un PIN per le serrature: consulta [Stanze e codici PIN](/help/devices/rooms-and-pin). Le serrature non sono disponibili in tutti i paesi di Alexa.

## TV e sintoamplificatori {#media}

**Tipo di dispositivo:** Dispositivo multimediale o Altoparlante. Scegli le interfacce che ha il tuo dispositivo:

| Interfaccia | msg.command | msg.payload |
|---|---|---|
| Ingresso | `SelectInput` | da `HDMI1` a `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Canale | `ChangeChannel`, `SkipChannels` | il numero o il nome, come testo: `"101"`, `"BBC 1"`; per `SkipChannels`, di quanti canali spostarsi: `1`, `-1` |
| Riproduzione | `Play`, `Pause`, `Stop`, `Next` e altri | uguale a msg.command |
| Altoparlante | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` o `-10`, `"ON"` o `"OFF"` |

Ingresso, canale, volume e disattivazione dell'audio funzionano con Alexa e Google. Google cambia canale per numero. La riproduzione funziona solo con Alexa.

Altoparlante (base) non ha `SetVolume`. Alexa e Google lo alzano o lo abbassano a passi. Google può anche disattivarne l'audio, con la versione 0.5.0 dei nodi Node-RED.

### Ingressi {#inputs}

| Dici | msg.payload |
|---|---|
| "HDMI 1" a "HDMI 4" | da `HDMI1` a `HDMI4` |
| "Phono" (con Google anche "record player") | `phono` |
| "Aux 1" (con Google anche "audio 1") | `audio1` |
| "Aux 2" (con Google anche "audio 2") | `audio2` |
| "Media player" (con Google anche "Chromecast") | `chromecast` |

Google riceve questi nomi solo in inglese. Segnala l'ingresso come stato con lo stesso valore, ad esempio `{ "input": "HDMI1" }`.
