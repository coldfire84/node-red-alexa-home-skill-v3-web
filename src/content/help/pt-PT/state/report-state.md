---
title: Mostrar o estado nas aplicações da Alexa e do Google
summary: Deixe as aplicações mostrar se uma luz está ligada, e deixe os sensores iniciar rotinas da Alexa.
order: 1
source: 1
contexts: report-state
related: state/acknowledge, reference/state-messages, troubleshoot/wrong-state
---

A comunicação de estado permite que as aplicações Alexa e Google Home mostrem o estado dos seus dispositivos, como se uma luz está ligada ou a temperatura da divisão, e que as rotinas da Alexa sejam iniciadas por sensores. É opcional: os comandos de voz funcionam sem ela.

## Ativar Informar estado {#turn-on}

1. Em **Os meus dispositivos**, escolha **Editar** no dispositivo.
2. Em **Relatório de estado**, ative **Informar estado** e escolha **Guardar**.

```warning
Desative Informar estado em qualquer dispositivo de que não envie o estado. Caso contrário, a Alexa pede um estado que nunca muda e pode mostrar o dispositivo como não estando a responder.
```

## Enviar o estado a partir do fluxo {#send}

Adicione um nó **alexa-smart-home-v3-state** para o dispositivo e envie-lhe mensagens. Há duas formas, e a maioria dos fluxos usa ambas:

1. **Depois de um comando:** ligue o nó **alexa-smart-home-v3** diretamente ao nó de estado. O nó de estado converte o comando em estado, por exemplo `TurnOn` em `power: "ON"`.
2. **Quando o dispositivo muda sozinho** (o próprio botão, um temporizador, outra aplicação): envie o novo estado a partir do seu próprio nó function. É uma atualização fora de banda:

```js
return { payload: { state: { power: msg.payload } }, acknowledge: true };
```

A [receita das tomadas](/help/recipes/plugs) mostra as duas. Utilize um nó de estado por dispositivo, para o mesmo dispositivo do respetivo nó de comandos.

## O que o nó de estado não consegue converter {#limits}

- As alterações relativas ("aumenta", "mais quente", "aumenta a temperatura") não são convertidas em estado: calcule o novo valor no seu fluxo e envie-o.
- As cenas, as mudanças de canal e a reprodução não têm estado: não as ligue ao nó de estado.
- O Google envia as velocidades das ventoinhas como `"S1"` a `"S10"`: converta-as primeiro em números.
- Não copie `msg.command` para as suas próprias mensagens de estado.

## Quando as aplicações são atualizadas {#when}

As luzes, tomadas, fechaduras, termóstatos, ventoinhas, estores e (só na Alexa) os sensores de contacto e de movimento são atualizados na Alexa e no Google de imediato. Os outros tipos de dispositivo mostram o estado guardado quando a aplicação o pede, por exemplo quando abre o dispositivo. Uma atualização idêntica à anterior é descartada, e as atualizações enviadas com menos de cerca de um segundo de intervalo podem ser combinadas.

Nem todas as interfaces têm estado: consulte as [mensagens de estado](/help/reference/state-messages).
