---
title: "Fechaduras, cenas e multimédia"
summary: Tranque e destranque, execute cenas e controle televisores e recetores.
order: 7
source: 1
related: devices/rooms-and-pin, devices/types, reference/messages
---

## Cenas {#scenes}

**Tipo de dispositivo:** Atividade/cena. **Interface:** Cena. Uma frase inicia várias coisas de uma vez.

```say
"Alexa, liga Noite de Cinema"
"Ok Google, ativa Noite de Cinema"
```

```flow scenes
```

O comando é `Activate` com `msg.payload` `"ON"`. As cenas não têm estado: não as ligue a um nó de estado.

## Fechaduras {#locks}

**Tipo de dispositivo:** Fechadura inteligente. **Interface:** Fechadura. Os comandos são `Lock` e `Unlock`, com o mesmo texto em `msg.payload`. Comunique `{ "lock": "LOCKED" }` ou `"UNLOCKED"` como estado.

O Google precisa de um PIN para as fechaduras: consulte [divisões e códigos PIN](/help/devices/rooms-and-pin). As fechaduras não estão disponíveis em todos os países da Alexa.

## Televisores e recetores {#media}

**Tipo de dispositivo:** Multimédia ou Altifalante. Escolha as interfaces que o seu dispositivo tem:

| Interface | msg.command | msg.payload |
|---|---|---|
| Entrada | `SelectInput` | de `HDMI1` a `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Canal | `ChangeChannel` | o número ou o nome, como texto: `"101"`, `"BBC 1"` |
| Reprodução | `Play`, `Pause`, `Stop`, `Next` e outros | o mesmo que msg.command |
| Altifalante | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` ou `-10`, `"ON"` ou `"OFF"` |

A entrada, o canal, a reprodução e o silêncio só funcionam com a Alexa; o Google pode definir e alterar o volume.
