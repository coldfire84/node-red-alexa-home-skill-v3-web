---
title: "Luzes de cor: cor e tons de branco"
summary: Defina uma cor ou um tom de branco pelo nome, nas lâmpadas que o suportam.
order: 2
source: 1
related: recipes/lights, reference/messages
device: ColorController
---

**Tipo de dispositivo:** Luz/lâmpada. **Interfaces:** Energia, Brilho, Cor, Temperatura de cor (escolha as que a sua lâmpada tem). Para Temperatura de cor, defina o intervalo que a sua lâmpada suporta, em kelvin.

## O que pode dizer {#say}

```say
"Alexa, põe [[device]] verde"
"Alexa, põe [[device]] em branco quente"
"Ok Google, põe [[device]] azul"
```

## O fluxo {#flow}

```flow colour-lights
```

## Importar {#import}

1. Escolha **Copiar fluxo** e, a seguir, no Node-RED, abra o menu principal e escolha **Import**. Cole e escolha **Import**.
2. Faça duplo clique em cada nó **alexa-smart-home-v3** (e no respetivo nó de estado), escolha a sua conta e o seu dispositivo e depois escolha **Done**.
3. Faça duplo clique em **Send to the bulb** e escolha o seu broker MQTT. A função envia para o tópico Tasmota [[topic]], criado a partir do nome do seu dispositivo. Se a sua lâmpada usar outro tópico, altere-o na função.
4. Escolha **Deploy**. Por baixo do nó do dispositivo vê **connected**.

## O que chega ao seu fluxo {#messages}

| Diz | msg.command | msg.payload |
|---|---|---|
| "põe verde" | `SetColor` | `{ "hue": 120, "saturation": 1, "brightness": 1 }` |
| "põe em branco quente" | `SetColorTemperature` | `2200` (kelvin) |
| "mais quente", "mais fria" (só Alexa) | `DecreaseColorTemperature`, `IncreaseColorTemperature` | o mesmo que msg.command |

Os tons com nome da Alexa: branco quente 2200, branco suave 2700, branco 4000, luz do dia 5500, branco frio 7000.

```tip
Comunique a cor ou a temperatura de cor como estado, não as duas na mesma atualização: uma substitui a outra.
```
