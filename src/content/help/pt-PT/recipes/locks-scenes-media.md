---
title: "Fechaduras, cenas e multimédia"
summary: Tranque e destranque, execute cenas e controle televisores e recetores.
order: 7
source: 4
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

O comando é `Activate` com `msg.payload` `"ON"`. As cenas não têm estado: um nó de estado ignora-as.

### Desligar uma cena {#scene-off}

Assinale **Pode ser desligada** em Atividade/cena para poder dizer "desliga" à cena, à Alexa ou ao Google. O seu fluxo recebe então `Deactivate` com `msg.payload` `"OFF"`. É o seu fluxo que decide o que significa desligar, como repor as luzes como estavam. Precisa da versão 0.5.0 dos nós do Node-RED.

## Fechaduras {#locks}

**Tipo de dispositivo:** Fechadura inteligente. **Interface:** Fechadura. Os comandos são `Lock` e `Unlock`, com o mesmo texto em `msg.payload`. Comunique `{ "lock": "LOCKED" }` ou `"UNLOCKED"` como estado.

O Google precisa de um PIN para as fechaduras: consulte [divisões e códigos PIN](/help/devices/rooms-and-pin). As fechaduras não estão disponíveis em todos os países da Alexa.

## Televisores e recetores {#media}

**Tipo de dispositivo:** Multimédia ou Altifalante. Escolha as interfaces que o seu dispositivo tem:

| Interface | msg.command | msg.payload |
|---|---|---|
| Entrada | `SelectInput` | de `HDMI1` a `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Canal | `ChangeChannel`, `SkipChannels` | o número ou o nome, como texto: `"101"`, `"BBC 1"`; em `SkipChannels`, quantos canais avançar ou recuar: `1`, `-1` |
| Reprodução | `Play`, `Pause`, `Stop`, `Next` e outros | o mesmo que msg.command |
| Altifalante | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` ou `-10`, `"ON"` ou `"OFF"` |

A entrada, o canal, o volume e o silêncio funcionam com a Alexa e o Google. O Google muda de canal por número. A reprodução só funciona com a Alexa.

O Altifalante (básico) não tem `SetVolume`. A Alexa e o Google aumentam-no ou diminuem-no por passos. O Google também o silencia, com a versão 0.5.0 dos nós do Node-RED.

### Entradas {#inputs}

| Diz | msg.payload |
|---|---|
| "HDMI 1" a "HDMI 4" | de `HDMI1` a `HDMI4` |
| "Phono" (no Google também "record player") | `phono` |
| "Aux 1" (no Google também "audio 1") | `audio1` |
| "Aux 2" (no Google também "audio 2") | `audio2` |
| "Media player" (no Google também "Chromecast") | `chromecast` |

O Google recebe estes nomes só em inglês. Comunique a entrada como estado com o mesmo valor, como `{ "input": "HDMI1" }`.
