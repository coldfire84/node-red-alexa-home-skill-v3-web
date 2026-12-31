---
title: "Persianas e ventiladores"
summary: Abra, feche e posicione persianas; defina a velocidade de ventiladores.
order: 5
source: 2
related: devices/types, reference/messages
---

**Tipo de dispositivo:** Persiana interna ou Persiana externa, ou Ventilador. **Interface:** Intervalo (e Energia para um ventilador). Funciona com a Alexa e o Google.

Para persianas, 0 é fechada e 100 é aberta. Para ventiladores e outros dispositivos, o intervalo vai de 0 a 10: baixo é 1, médio 5 e alto 10.

## O que você pode falar {#say}

```say
"Alexa, abra [[device|Persiana da Sala]]"
"Alexa, coloque [[device|Persiana da Sala]] em 50"
"Ok Google, feche [[device|Persiana da Sala]]"
```

## O fluxo {#flow}

Este fluxo é para uma persiana com Tasmota no modo shutter. Ele guarda a posição, para que "suba" e "abaixe" funcionem, e informa a nova posição como estado.

```flow blinds
```

## Importar {#import}

1. Escolha **Copiar fluxo** e depois, no Node-RED, abra o menu principal e escolha **Import**. Cole e escolha **Import**.
2. Clique duas vezes em cada nó **alexa-smart-home-v3** (e no nó de estado dele), escolha sua conta e seu dispositivo e depois escolha **Done**.
3. Escolha seu broker MQTT em **Send to the blind**. A função envia para o tópico do Tasmota [[topic]], criado a partir do nome do seu dispositivo. Se a sua persiana usa outro tópico, troque na função.
4. Escolha **Deploy**. Embaixo do nó do dispositivo aparece **connected**.

## O que chega no seu fluxo {#messages}

| Você fala | msg.command | msg.payload |
|---|---|---|
| "abra", "feche", "coloque em 50" | `SetRangeValue` | `100`, `0`, `50` |
| "suba", "abaixe" (só Alexa) | `AdjustRangeValue` | `10` ou `-10` |

## Ventiladores {#fans}

Com o Google, a velocidade do ventilador chega como texto, de `"S1"` a `"S10"`. Ligada direto ao nó de estado, ela é informada como `rangeValue` de 1 a 10. No estado que o seu fluxo monta, transforme em número antes. Se o ventilador tiver a interface Energia, informe um ventilador desligado com `power`, não com velocidade 0.
