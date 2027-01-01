---
title: "Luzes: ligar, desligar e brilho"
summary: Ligue e desligue uma luz, defina o brilho e mostre o estado nas aplicações da Alexa e do Google.
order: 1
source: 4
related: recipes/colour-lights, state/report-state, devices/types
device: BrightnessController
---

**Tipo de dispositivo:** Luz/lâmpada. **Interfaces:** Energia, Brilho. Funciona com a Alexa e o Google. Ative **Informar estado** no dispositivo.

## O que pode dizer {#say}

```say
"Alexa, liga [[device]]"
"Ok Google, põe [[device]] a 40 por cento"
"Alexa, diminui [[device]]"
```

## O fluxo {#flow}

A função transforma cada comando numa mensagem para uma luz com firmware Tasmota, enviada por MQTT. Para outro tipo de luz, altere a função, ou substitua-a, juntamente com o nó MQTT, pelos nós da sua luz.

```flow lights
```

## Importar {#import}

1. Escolha **Copiar fluxo** e, a seguir, no Node-RED, abra o menu principal e escolha **Import**. Cole e escolha **Import**.
2. Faça duplo clique em cada nó **alexa-smart-home-v3** (e no respetivo nó de estado), escolha a sua conta e o seu dispositivo e depois escolha **Done**.
3. Faça duplo clique em **Send to the light** e escolha o seu broker MQTT. A função envia para o tópico Tasmota [[topic]], criado a partir do nome do seu dispositivo. Se a sua luz usar outro tópico, altere-o na função.
4. Escolha **Deploy**. Por baixo do nó do dispositivo vê **connected**.

## O que chega ao seu fluxo {#messages}

| Diz | msg.command | msg.payload |
|---|---|---|
| "liga" | `TurnOn` | `"ON"` |
| "desliga" | `TurnOff` | `"OFF"` |
| "põe a 40 por cento" | `SetBrightness` | `40` |
| "aumenta", "diminui" (só Alexa) | `AdjustBrightness` | `25` ou `-25` |

Cada mensagem tem também `msg.name` (o nome do dispositivo) e `msg.acknowledge`. Consulte as [mensagens de cada interface](/help/reference/messages).

## Mostrar o estado da luz {#state}

O fluxo envia cada comando também para o nó de estado, por isso as aplicações da Alexa e do Google mostram a luz ligada ou desligada e com o brilho que definiu. Para "aumenta" e "diminui", o nó de estado soma a alteração ao último brilho que comunicou. Com a versão 0.6.0 dos nós do Node-RED, mantém esse brilho quando faz deploy, e depois de o Node-RED arrancar usa o último brilho que o serviço tem, assim que tiver a lista de dispositivos. Comunique a partir do seu fluxo o brilho real da luz sempre que puder (consulte [comunicar o estado](/help/state/report-state)).
