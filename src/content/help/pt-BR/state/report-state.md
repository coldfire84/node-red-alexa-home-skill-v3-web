---
title: "Mostrar o estado nos apps da Alexa e do Google"
summary: Deixe os apps mostrarem se uma luz está acesa, e deixe sensores iniciarem rotinas da Alexa.
order: 1
source: 1
contexts: report-state
related: state/acknowledge, reference/state-messages, troubleshoot/wrong-state
---

O relatório de estado permite que os apps Alexa e Google Home mostrem o estado dos seus dispositivos, como se uma luz está acesa ou qual a temperatura do cômodo, e que rotinas da Alexa sejam iniciadas por sensores. É opcional: os comandos de voz funcionam sem ele.

## Ativar Informar estado {#turn-on}

1. Em **Meus dispositivos**, escolha **Editar** no dispositivo.
2. Em **Relatório de estado**, ative **Informar estado** e escolha **Salvar**.

```warning
Desative Informar estado em qualquer dispositivo cujo estado você não envia. Caso contrário, a Alexa pede um estado que nunca muda e pode mostrar o dispositivo como sem resposta.
```

## Enviar o estado pelo seu fluxo {#send}

Adicione um nó **alexa-smart-home-v3-state** para o dispositivo e envie mensagens a ele. Há duas formas, e a maioria dos fluxos usa as duas:

1. **Depois de um comando:** ligue o nó **alexa-smart-home-v3** direto ao nó de estado. O nó de estado transforma o comando em estado para você, por exemplo `TurnOn` em `power: "ON"`.
2. **Quando o dispositivo muda sozinho** (o próprio botão, um timer, outro app): envie o novo estado pelo seu próprio nó de função. Isso é uma atualização fora de banda:

```js
return { payload: { state: { power: msg.payload } }, acknowledge: true };
```

A [receita de tomadas](/help/recipes/plugs) mostra as duas. Use um nó de estado por dispositivo, para o mesmo dispositivo do nó de comando.

## O que o nó de estado não converte {#limits}

- Mudanças relativas ("aumente", "mais quente", "aumente a temperatura") não viram estado: calcule o novo valor no seu fluxo e envie.
- Cenas, troca de canal e reprodução não têm estado: não as ligue ao nó de estado.
- O Google envia a velocidade do ventilador como `"S1"` a `"S10"`: transforme em número antes.
- Não copie `msg.command` nas suas próprias mensagens de estado.

## Quando os apps são atualizados {#when}

Luzes, tomadas, fechaduras, termostatos, ventiladores, persianas e (só na Alexa) sensores de contato e de movimento são atualizados na Alexa e no Google na hora. Os outros tipos de dispositivo mostram o estado guardado quando o app pede, por exemplo quando você abre o dispositivo. Uma atualização idêntica à anterior é descartada, e atualizações enviadas com cerca de um segundo de diferença podem ser combinadas.

Nem toda interface tem estado: veja as [mensagens de estado](/help/reference/state-messages).
