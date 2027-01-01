---
title: A aplicação mostra o estado errado
summary: Quando a aplicação da Alexa ou do Google mostra uma luz desligada quando está ligada, ou uma temperatura antiga.
order: 3
source: 3
related: state/report-state, reference/state-messages
---

As aplicações mostram o último estado que o seu fluxo comunicou. Se estiver errado, o fluxo não está a comunicar uma alteração.

1. **Informar estado está ativo** no dispositivo? Consulte [comunicar o estado](/help/state/report-state).
2. **O nó de estado recebe a alteração?** Adicione um nó debug antes do nó de estado. As alterações feitas no próprio dispositivo (o botão, um temporizador) precisam de uma atualização fora de banda a partir do seu fluxo.
3. **A mensagem está no formato certo?** Tem de ser `msg.payload.state` com os nomes e valores certos. Consulte as [mensagens de estado](/help/reference/state-messages). Procure avisos na barra lateral de depuração do Node-RED: o nó de estado diz o que deve corrigir, por exemplo `brightness must be a whole number from 0 to 100; got 500`.
4. **`msg.acknowledge` é true?** Com Auto Acknowledge desativado, os comandos chegam com `false` e o respetivo estado não é comunicado.
5. **Alterações relativas:** para "aumenta" ou "aumenta a temperatura", o nó de estado soma a alteração ao último estado que comunicou. A versão 0.6.0 dos nós do Node-RED mantém esse estado quando faz deploy, e depois de o Node-RED arrancar usa o último estado que o serviço tem, assim que tiver a lista de dispositivos. As versões anteriores não conhecem o estado depois de um arranque ou de um deploy. Envie o estado real do dispositivo a partir do seu fluxo uma vez, e depois de qualquer alteração feita no dispositivo.
6. **O mesmo valor duas vezes:** uma repetição do último estado que o seu fluxo enviou é descartada, e as atualizações com menos de meio segundo de intervalo são combinadas. Sempre que puder, comunique o resultado (`volume: 40`) em vez de uma alteração (`volumeDelta: 5`), para que a aplicação mostre o valor real.
