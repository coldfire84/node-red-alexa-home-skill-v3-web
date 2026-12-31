---
title: "Estores e ventoinhas"
summary: Abra, feche e posicione estores; defina a velocidade das ventoinhas.
order: 5
source: 2
related: devices/types, reference/messages
---

**Tipo de dispositivo:** Estore de interior ou Estore de exterior, ou Ventilador. **Interface:** Intervalo (e Energia numa ventoinha). Funciona com a Alexa e o Google.

Nos estores, 0 é fechado e 100 é aberto. Nas ventoinhas e noutros dispositivos, o intervalo vai de 0 a 10: baixo é 1, médio 5 e alto 10.

## O que pode dizer {#say}

```say
"Alexa, abre [[device|Estore da Sala]]"
"Alexa, põe [[device|Estore da Sala]] a 50"
"Ok Google, fecha [[device|Estore da Sala]]"
```

## O fluxo {#flow}

Este fluxo é para um estore com um módulo de estores Tasmota. Guarda a posição, para que "sobe" e "desce" funcionem, e comunica a nova posição como estado.

```flow blinds
```

## Importar {#import}

1. Escolha **Copiar fluxo** e, a seguir, no Node-RED, abra o menu principal e escolha **Import**. Cole e escolha **Import**.
2. Faça duplo clique em cada nó **alexa-smart-home-v3** (e no respetivo nó de estado), escolha a sua conta e o seu dispositivo e depois escolha **Done**.
3. Escolha o seu broker MQTT em **Send to the blind**. A função envia para o tópico Tasmota [[topic]], criado a partir do nome do seu dispositivo. Se o seu estore usar outro tópico, altere-o na função.
4. Escolha **Deploy**. Por baixo do nó do dispositivo vê **connected**.

## O que chega ao seu fluxo {#messages}

| Diz | msg.command | msg.payload |
|---|---|---|
| "abre", "fecha", "põe a 50" | `SetRangeValue` | `100`, `0`, `50` |
| "sobe", "desce" (só Alexa) | `AdjustRangeValue` | `10` ou `-10` |

## Ventoinhas {#fans}

Com o Google, a velocidade de uma ventoinha chega como texto, de `"S1"` a `"S10"`. Ligada diretamente ao nó de estado, é comunicada como `rangeValue` de 1 a 10. No estado que o seu fluxo cria, converta-a primeiro num número. Se a ventoinha tiver a interface Energia, comunique uma ventoinha desligada com `power`, e não com uma velocidade de 0.
