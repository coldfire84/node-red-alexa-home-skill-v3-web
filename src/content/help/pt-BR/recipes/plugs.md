---
title: "Tomadas e interruptores: ligar e desligar"
summary: Controle uma tomada ou um interruptor inteligente e mantenha os apps certos quando alguém aperta o botão dele.
order: 3
source: 1
related: state/report-state, guides/mqtt-tasmota
device: PowerController
---

**Tipo de dispositivo:** Tomada inteligente ou Interruptor inteligente. **Interface:** Energia. Funciona com a Alexa e o Google. Ative **Informar estado** no dispositivo.

## O que você pode falar {#say}

```say
"Alexa, desligue [[device]]"
"Ok Google, ligue [[device]]"
```

## O fluxo {#flow}

A linha de cima envia os comandos para a tomada. A linha de baixo escuta os relatórios da própria tomada, então, quando alguém aperta o botão da tomada, a Alexa e o Google também mostram o novo estado. Isso se chama atualização fora de banda.

```flow plugs
```

## Importar {#import}

1. Escolha **Copiar fluxo** e depois, no Node-RED, abra o menu principal e escolha **Import**. Cole e escolha **Import**.
2. Clique duas vezes em cada nó **alexa-smart-home-v3** (e no nó de estado dele), escolha sua conta e seu dispositivo e depois escolha **Done**.
3. Escolha seu broker MQTT nos dois nós MQTT. O fluxo usa o tópico do Tasmota [[topic]], criado a partir do nome do seu dispositivo. Se a sua tomada usa outro tópico, troque na função e no nó **mqtt in**.
4. Escolha **Deploy**. Embaixo do nó do dispositivo aparece **connected**.

## O que chega no seu fluxo {#messages}

| Você fala | msg.command | msg.payload |
|---|---|---|
| "ligue" | `TurnOn` | `"ON"` |
| "desligue" | `TurnOff` | `"OFF"` |
