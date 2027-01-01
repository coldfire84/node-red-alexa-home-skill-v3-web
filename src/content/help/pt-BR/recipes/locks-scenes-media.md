---
title: "Fechaduras, cenas e mídia"
summary: Tranque e destranque, execute cenas e controle TVs e receivers.
order: 7
source: 4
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

O comando é `Activate` com `msg.payload` `"ON"`. Cenas não têm estado: um nó de estado as ignora.

### Desligar uma cena {#scene-off}

Marque **Pode ser desligada** em Atividade/cena para que as pessoas possam dizer "desligue" para a cena, à Alexa ou ao Google. O seu fluxo recebe então `Deactivate` com `msg.payload` `"OFF"`. O seu fluxo decide o que desligar significa, como voltar as luzes ao que eram antes. Precisa da versão 0.5.0 dos nós do Node-RED.

## Fechaduras {#locks}

**Tipo de dispositivo:** Fechadura inteligente. **Interface:** Fechadura. Os comandos são `Lock` e `Unlock`, com o mesmo texto em `msg.payload`. Informe `{ "lock": "LOCKED" }` ou `"UNLOCKED"` como estado.

O Google exige PIN para fechaduras: veja [cômodos e códigos PIN](/help/devices/rooms-and-pin). As fechaduras não estão disponíveis em todos os países da Alexa.

## TVs e receivers {#media}

**Tipo de dispositivo:** Multimídia ou Alto-falante. Escolha as interfaces que o seu aparelho tem:

| Interface | msg.command | msg.payload |
|---|---|---|
| Entrada | `SelectInput` | `HDMI1` a `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Canal | `ChangeChannel`, `SkipChannels` | o número ou o nome, como texto: `"101"`, `"BBC 1"`; para `SkipChannels`, quantos canais avançar ou voltar: `1`, `-1` |
| Reprodução | `Play`, `Pause`, `Stop`, `Next` e outros | o mesmo que msg.command |
| Alto-falante | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` ou `-10`, `"ON"` ou `"OFF"` |

Entrada, canal, volume e mudo funcionam com a Alexa e o Google. O Google muda de canal pelo número. Reprodução funciona só com a Alexa.

Alto-falante (básico) não tem `SetVolume`. A Alexa e o Google aumentam ou diminuem o volume em passos. O Google também o coloca no mudo, com a versão 0.5.0 dos nós do Node-RED.

### Entradas {#inputs}

| Você fala | msg.payload |
|---|---|
| "HDMI 1" a "HDMI 4" | `HDMI1` a `HDMI4` |
| "Phono" (no Google também "record player") | `phono` |
| "Aux 1" (no Google também "audio 1") | `audio1` |
| "Aux 2" (no Google também "audio 2") | `audio2` |
| "Media player" (no Google também "Chromecast") | `chromecast` |

O Google recebe esses nomes só em inglês. Informe a entrada como estado com o mesmo valor, como `{ "input": "HDMI1" }`.
