---
title: "O app mostra o estado errado"
summary: Quando o app Alexa ou Google mostra uma luz apagada quando ela está acesa, ou uma temperatura antiga.
order: 3
source: 3
related: state/report-state, reference/state-messages
---

Os apps mostram o último estado que o seu fluxo informou. Se ele estiver errado, o fluxo não está informando uma mudança.

1. **Informar estado está ativado** no dispositivo? Veja [informar estado](/help/state/report-state).
2. **O nó de estado recebe a mudança?** Adicione um nó debug antes do nó de estado. Mudanças feitas no próprio dispositivo (o botão dele, um timer) precisam de uma atualização fora de banda vinda do seu fluxo.
3. **A mensagem está no formato certo?** Ela precisa ser `msg.payload.state` com os nomes e valores certos. Veja as [mensagens de estado](/help/reference/state-messages). Procure avisos na barra lateral de depuração do Node-RED: o nó de estado diz o que corrigir, por exemplo `brightness must be a whole number from 0 to 100; got 500`.
4. **`msg.acknowledge` é true?** Com Auto Acknowledge desligado, os comandos chegam com `false` e o estado deles não é informado.
5. **Mudanças relativas:** para "aumente" ou "aumente a temperatura", o nó de estado soma a mudança ao último estado que ele informou. A versão 0.6.0 dos nós do Node-RED mantém esse estado quando você faz um deploy e, depois que o Node-RED inicia, usa o último estado que o serviço tem, assim que tiver a lista de dispositivos. Versões mais antigas não sabem o estado depois de uma inicialização ou de um deploy. Envie o estado real do dispositivo pelo seu fluxo uma vez, e depois de qualquer mudança feita no próprio dispositivo.
6. **Mesmo valor duas vezes:** uma repetição do último estado que o seu fluxo enviou é descartada, e atualizações com menos de meio segundo de diferença são combinadas. Sempre que puder, informe o resultado (`volume: 40`) em vez da variação (`volumeDelta: 5`), para que o app mostre o valor real.
