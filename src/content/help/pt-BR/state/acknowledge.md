---
title: "Confirmar comandos"
summary: Diga à Alexa e ao Google se um comando funcionou, em vez de supor que sim.
order: 2
source: 2
related: state/report-state, reference/node-settings
---

Cada nó **alexa-smart-home-v3** vem com **Auto Acknowledge** ligado quando você o adiciona. O nó então avisa a Alexa ou o Google na hora que o comando funcionou. Isso é o certo para quase todos os fluxos.

## Conferir antes {#manual}

Se você quer conferir se o dispositivo fez mesmo o que foi pedido (um portão de garagem, por exemplo), desligue **Auto Acknowledge** e responda você mesmo:

1. Passe a mensagem do nó **alexa-smart-home-v3** pelos seus próprios nós. Mantenha a mensagem original: os campos ocultos dela (`msg._messageId`, `msg._endpointId`, `msg._confId`) identificam o comando.
2. Defina `msg.acknowledge` como `true` se funcionou, ou `false` se não.
3. Envie a mensagem a um nó **alexa-smart-home-v3-resp**.

```warning
Responda em até 1 segundo depois do comando. A Alexa para de esperar depois de cerca de 1,5 segundo e o Google depois de 2 segundos, e então diz que o dispositivo não está respondendo. Um nó de resposta que recebe uma resposta atrasada mostra um aviso no Node-RED.
```

Com Auto Acknowledge desligado, as mensagens chegam com `msg.acknowledge` igual a `false`. Defina como `true` antes de elas chegarem também a um nó de estado, senão o estado delas não é informado.
