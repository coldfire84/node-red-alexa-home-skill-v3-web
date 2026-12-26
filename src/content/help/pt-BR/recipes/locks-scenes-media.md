---
title: "Fechaduras, cenas e mídia"
summary: Tranque e destranque, execute cenas e controle TVs e receivers.
order: 7
source: 1
related: devices/rooms-and-pin, devices/types, reference/messages
---

## Cenas {#scenes}

**Tipo de dispositivo:** Atividade/cena. **Interface:** Cena. Uma frase inicia várias coisas de uma vez.

```say
"Alexa, ligue Noite de Cinema"
"Ok Google, ative Noite de Cinema"
```

```flow scenes
```

O comando é `Activate` com `msg.payload` `"ON"`. Cenas não têm estado: não as ligue a um nó de estado.

## Fechaduras {#locks}

**Tipo de dispositivo:** Fechadura inteligente. **Interface:** Fechadura. Os comandos são `Lock` e `Unlock`, com o mesmo texto em `msg.payload`. Informe `{ "lock": "LOCKED" }` ou `"UNLOCKED"` como estado.

O Google exige PIN para fechaduras: veja [cômodos e códigos PIN](/help/devices/rooms-and-pin). As fechaduras não estão disponíveis em todos os países da Alexa.

## TVs e receivers {#media}

**Tipo de dispositivo:** Multimídia ou Alto-falante. Escolha as interfaces que o seu aparelho tem:

| Interface | msg.command | msg.payload |
|---|---|---|
| Entrada | `SelectInput` | `HDMI1` a `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Canal | `ChangeChannel` | o número ou o nome, como texto: `"101"`, `"BBC 1"` |
| Reprodução | `Play`, `Pause`, `Stop`, `Next` e outros | o mesmo que msg.command |
| Alto-falante | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` ou `-10`, `"ON"` ou `"OFF"` |

Entrada, canal, reprodução e mudo funcionam só com a Alexa; o Google pode definir e alterar o volume.
