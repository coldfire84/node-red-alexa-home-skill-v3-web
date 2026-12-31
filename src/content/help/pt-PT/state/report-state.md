---
title: Mostrar o estado nas aplicações da Alexa e do Google
summary: Deixe as aplicações mostrar se uma luz está ligada, e deixe os sensores iniciar rotinas da Alexa.
order: 1
source: 2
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
2. **Quando o dispositivo muda sozinho** (o próprio botão, um temporizador, outra aplicação): envie o novo estado a partir do seu próprio nó function. É uma atualização fora de banda. Não tem `msg.command`, por isso não precisa de `msg.acknowledge`:

```js
return { payload: { state: { power: msg.payload } } };
```

A [receita das tomadas](/help/recipes/plugs) mostra as duas. Utilize um nó de estado por dispositivo, para o mesmo dispositivo do respetivo nó de comandos.

## O que o nó de estado faz com os comandos {#limits}

- As alterações relativas ("aumenta", "mais quente", "aumenta a temperatura") são somadas ao último estado que o nó comunicou, e mantidas dentro do intervalo. Para "mais quente" e "mais frio", assume uma alteração de 500 kelvin: se o seu fluxo alterar a luz noutra quantidade, comunique o valor real.
- Depois de o Node-RED arrancar, ou de um deploy reiniciar os nós, o nó ainda não conhece o valor atual. Até lá não comunica nada para o brilho e a temperatura de cor, e envia a alteração para a percentagem, o intervalo, o volume e a temperatura pretendida. Envie o estado do dispositivo uma vez para o definir.
- O Google envia as velocidades das ventoinhas como `"S1"` a `"S10"`. O nó de estado comunica-as como `rangeValue` de 1 a 10. No estado que o seu fluxo cria, use o número.
- As cenas, as mudanças de canal e a reprodução não têm estado. O nó de estado ignora-as.
- O modo de termóstato `ON` do Google não é um estado que o nó aceite: consulte [termóstatos](/help/recipes/thermostats#on).
- Não copie `msg.command` para as suas próprias mensagens de estado.

## Quando as aplicações são atualizadas {#when}

As luzes, tomadas, fechaduras, termóstatos, ventoinhas, estores e (só na Alexa) os sensores de contacto e de movimento são atualizados na Alexa e no Google de imediato. Os outros tipos de dispositivo mostram o estado guardado quando a aplicação o pede, por exemplo quando abre o dispositivo.

A primeira atualização de um dispositivo é enviada de imediato. As atualizações do meio segundo seguinte são combinadas e enviadas em conjunto: um valor posterior substitui um anterior, e as alterações (os nomes terminados em Delta) são somadas. Uma repetição do último estado que o seu fluxo enviou é descartada, exceto as alterações. O serviço também descarta uma atualização igual ao estado que já tem.

Nem todas as interfaces têm estado: consulte as [mensagens de estado](/help/reference/state-messages).
