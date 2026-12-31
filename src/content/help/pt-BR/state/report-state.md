---
title: "Mostrar o estado nos apps da Alexa e do Google"
summary: Deixe os apps mostrarem se uma luz está acesa, e deixe sensores iniciarem rotinas da Alexa.
order: 1
source: 2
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
2. **Quando o dispositivo muda sozinho** (o próprio botão, um timer, outro app): envie o novo estado pelo seu próprio nó de função. Isso é uma atualização fora de banda. Ela não tem `msg.command`, então não precisa de `msg.acknowledge`:

```js
return { payload: { state: { power: msg.payload } } };
```

A [receita de tomadas](/help/recipes/plugs) mostra as duas. Use um nó de estado por dispositivo, para o mesmo dispositivo do nó de comando.

## O que o nó de estado faz com os comandos {#limits}

- Mudanças relativas ("aumente", "mais quente", "aumente a temperatura") são somadas ao último estado que o nó informou, sem sair do intervalo. Para "mais quente" e "mais fria", ele supõe uma mudança de 500 kelvin: se o seu fluxo muda a luz em outra quantidade, informe o valor real.
- Depois que o Node-RED inicia, ou que um deploy reinicia os nós, o nó ainda não sabe o valor atual. Até lá, ele não informa nada para brilho e temperatura de cor, e envia a variação para porcentagem, intervalo, volume e temperatura desejada. Envie o estado do dispositivo uma vez para defini-lo.
- O Google envia a velocidade do ventilador como `"S1"` a `"S10"`. O nó de estado informa como `rangeValue` de 1 a 10. No estado que o seu fluxo monta, use o número.
- Cenas, troca de canal e reprodução não têm estado. O nó de estado as ignora.
- O modo de termostato `ON` do Google não é um estado que o nó aceita: veja [termostatos](/help/recipes/thermostats#on).
- Não copie `msg.command` nas suas próprias mensagens de estado.

## Quando os apps são atualizados {#when}

Luzes, tomadas, fechaduras, termostatos, ventiladores, persianas e (só na Alexa) sensores de contato e de movimento são atualizados na Alexa e no Google na hora. Os outros tipos de dispositivo mostram o estado guardado quando o app pede, por exemplo quando você abre o dispositivo.

A primeira atualização de um dispositivo é enviada na hora. As atualizações do meio segundo seguinte são combinadas e enviadas juntas: um valor mais recente substitui um anterior, e as variações (os nomes terminados em Delta) são somadas. Uma repetição do último estado que o seu fluxo enviou é descartada, exceto as variações. O serviço também descarta uma atualização igual ao estado que ele já tem.

Nem toda interface tem estado: veja as [mensagens de estado](/help/reference/state-messages).
