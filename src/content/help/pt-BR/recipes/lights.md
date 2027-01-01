---
title: "Luzes: ligar, desligar e brilho"
summary: Ligue e desligue uma luz, ajuste o brilho e mostre o estado dela nos apps da Alexa e do Google.
order: 1
source: 4
related: recipes/colour-lights, state/report-state, devices/types
device: BrightnessController
---

**Tipo de dispositivo:** Luz/lâmpada. **Interfaces:** Energia, Brilho. Funciona com a Alexa e o Google. Ative **Informar estado** no dispositivo.

## O que você pode falar {#say}

```say
"Alexa, ligue [[device]]"
"Ok Google, coloque [[device]] em 40 por cento"
"Alexa, diminua [[device]]"
```

## O fluxo {#flow}

A função transforma cada comando em uma mensagem para uma luz com firmware Tasmota, enviada via MQTT. Para outro tipo de luz, altere a função, ou troque a função e o nó MQTT pelos nós da sua luz.

```flow lights
```

## Importar {#import}

1. Escolha **Copiar fluxo** e depois, no Node-RED, abra o menu principal e escolha **Import**. Cole e escolha **Import**.
2. Clique duas vezes em cada nó **alexa-smart-home-v3** (e no nó de estado dele), escolha sua conta e seu dispositivo e depois escolha **Done**.
3. Clique duas vezes em **Send to the light** e escolha seu broker MQTT. A função envia para o tópico do Tasmota [[topic]], criado a partir do nome do seu dispositivo. Se a sua luz usa outro tópico, troque na função.
4. Escolha **Deploy**. Embaixo do nó do dispositivo aparece **connected**.

## O que chega no seu fluxo {#messages}

| Você fala | msg.command | msg.payload |
|---|---|---|
| "ligue" | `TurnOn` | `"ON"` |
| "desligue" | `TurnOff` | `"OFF"` |
| "coloque em 40 por cento" | `SetBrightness` | `40` |
| "aumente", "diminua" (só Alexa) | `AdjustBrightness` | `25` ou `-25` |

Toda mensagem também traz `msg.name` (o nome do dispositivo) e `msg.acknowledge`. Veja as [mensagens de cada interface](/help/reference/messages).

## Mostrar o estado da luz {#state}

O fluxo também envia cada comando ao nó de estado, para que os apps da Alexa e do Google mostrem a luz ligada ou desligada e com o brilho que você definiu. Para "aumente" e "diminua", o nó de estado soma a mudança ao último brilho que ele informou. Com a versão 0.6.0 dos nós do Node-RED, ele mantém esse brilho quando você faz um deploy e, depois que o Node-RED inicia, usa o último brilho que o serviço tem, assim que tiver a lista de dispositivos. Informe pelo seu fluxo o brilho real da luz quando puder (veja [informar estado](/help/state/report-state)).
