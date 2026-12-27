---
title: "Luzes coloridas: cor e tons de branco"
summary: Defina uma cor ou um tom de branco pelo nome, em lâmpadas compatíveis.
order: 2
source: 1
related: recipes/lights, reference/messages
device: ColorController
---

**Tipo de dispositivo:** Luz/lâmpada. **Interfaces:** Energia, Brilho, Cor, Temperatura de cor (escolha as que a sua lâmpada tem). Em Temperatura de cor, defina o intervalo que a lâmpada aceita, em kelvin.

## O que você pode falar {#say}

```say
"Alexa, deixe [[device]] verde"
"Alexa, deixe [[device]] em branco quente"
"Ok Google, deixe [[device]] azul"
```

## O fluxo {#flow}

```flow colour-lights
```

## Importar {#import}

1. Escolha **Copiar fluxo** e depois, no Node-RED, abra o menu principal e escolha **Import**. Cole e escolha **Import**.
2. Clique duas vezes em cada nó **alexa-smart-home-v3** (e no nó de estado dele), escolha sua conta e seu dispositivo e depois escolha **Done**.
3. Clique duas vezes em **Send to the bulb** e escolha seu broker MQTT. A função envia para o tópico do Tasmota [[topic]], criado a partir do nome do seu dispositivo. Se a sua lâmpada usa outro tópico, troque na função.
4. Escolha **Deploy**. Embaixo do nó do dispositivo aparece **connected**.

## O que chega no seu fluxo {#messages}

| Você fala | msg.command | msg.payload |
|---|---|---|
| "deixe verde" | `SetColor` | `{ "hue": 120, "saturation": 1, "brightness": 1 }` |
| "deixe em branco quente" | `SetColorTemperature` | `2200` (kelvin) |
| "mais quente", "mais fria" (só Alexa) | `DecreaseColorTemperature`, `IncreaseColorTemperature` | o mesmo que msg.command |

Os tons com nome da Alexa: branco quente 2200, branco suave 2700, branco 4000, luz do dia 5500, branco frio 7000.

```tip
Informe como estado a cor ou a temperatura de cor, não as duas na mesma atualização: uma substitui a outra.
```
