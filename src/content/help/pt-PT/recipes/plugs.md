---
title: "Tomadas e interruptores: ligar e desligar"
summary: Controle uma tomada ou um interruptor inteligente, e mantenha as aplicações certas quando alguém carrega no botão.
order: 3
source: 1
related: state/report-state, guides/mqtt-tasmota
device: PowerController
---

**Tipo de dispositivo:** Tomada inteligente ou Interruptor inteligente. **Interface:** Energia. Funciona com a Alexa e o Google. Ative **Informar estado** no dispositivo.

## O que pode dizer {#say}

```say
"Alexa, desliga [[device]]"
"Ok Google, liga [[device]]"
```

## O fluxo {#flow}

A fila de cima envia os comandos para a tomada. A fila de baixo escuta os relatórios da própria tomada, por isso, quando alguém carrega no botão da tomada, a Alexa e o Google também mostram o novo estado. Chama-se a isto uma atualização fora de banda.

```flow plugs
```

## Importar {#import}

1. Escolha **Copiar fluxo** e, a seguir, no Node-RED, abra o menu principal e escolha **Import**. Cole e escolha **Import**.
2. Faça duplo clique em cada nó **alexa-smart-home-v3** (e no respetivo nó de estado), escolha a sua conta e o seu dispositivo e depois escolha **Done**.
3. Escolha o seu broker MQTT nos dois nós MQTT. O fluxo usa o tópico Tasmota [[topic]], criado a partir do nome do seu dispositivo. Se a sua tomada usar outro tópico, altere-o na função e no nó **mqtt in**.
4. Escolha **Deploy**. Por baixo do nó do dispositivo vê **connected**.

## O que chega ao seu fluxo {#messages}

| Diz | msg.command | msg.payload |
|---|---|---|
| "liga" | `TurnOn` | `"ON"` |
| "desliga" | `TurnOff` | `"OFF"` |
