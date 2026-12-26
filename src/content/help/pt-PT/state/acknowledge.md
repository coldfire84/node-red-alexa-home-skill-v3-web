---
title: Confirmar comandos
summary: Diga à Alexa e ao Google se um comando funcionou, em vez de o dar como certo.
order: 2
source: 1
related: state/report-state, reference/node-settings
---

Cada nó **alexa-smart-home-v3** tem **Auto Acknowledge** ativado quando o adiciona. O nó diz então de imediato à Alexa ou ao Google que o comando funcionou. É o adequado em quase todos os fluxos.

## Verificar primeiro {#manual}

Se quiser verificar que o dispositivo fez mesmo o que lhe foi pedido (um portão de garagem, por exemplo), desative **Auto Acknowledge** e responda o próprio fluxo:

1. Passe a mensagem do nó **alexa-smart-home-v3** pelos seus próprios nós. Mantenha a mensagem original: os campos ocultos (`msg._messageId`, `msg._endpointId`, `msg._confId`) identificam o comando.
2. Defina `msg.acknowledge` como `true` se funcionou e `false` se não.
3. Envie-a para um nó **alexa-smart-home-v3-resp**.

```warning
A resposta tem de chegar ao serviço até 2 segundos depois do comando. Se chegar mais tarde, a Alexa ou o Google dizem que o dispositivo não está a responder.
```

Com Auto Acknowledge desativado, as mensagens chegam com `msg.acknowledge` definido como `false`. Defina-o como `true` também antes de chegarem a um nó de estado, senão o respetivo estado não é comunicado.
