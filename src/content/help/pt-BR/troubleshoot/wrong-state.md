---
title: "O app mostra o estado errado"
summary: Quando o app Alexa ou Google mostra uma luz apagada quando ela está acesa, ou uma temperatura antiga.
order: 3
source: 1
related: state/report-state, reference/state-messages
---

Os apps mostram o último estado que o seu fluxo informou. Se ele estiver errado, o fluxo não está informando uma mudança.

1. **Informar estado está ativado** no dispositivo? Veja [informar estado](/help/state/report-state).
2. **O nó de estado recebe a mudança?** Adicione um nó debug antes do nó de estado. Mudanças feitas no próprio dispositivo (o botão dele, um timer) precisam de uma atualização fora de banda vinda do seu fluxo.
3. **A mensagem está no formato certo?** Ela precisa ser `msg.payload.state` com os nomes e valores certos. Veja as [mensagens de estado](/help/reference/state-messages). Procure avisos na barra lateral de depuração do Node-RED.
4. **`msg.acknowledge` é true?** Com Auto Acknowledge desligado, os comandos chegam com `false` e o estado deles não é informado.
5. **Mudanças relativas:** "aumente" ou "aumente a temperatura" não viram estado. Informe o valor resultante.
6. **Mesmo valor duas vezes:** uma atualização idêntica à anterior é descartada, então pequenas mudanças repetidas podem se perder. Informe o resultado (`volume: 40`), não a variação (`volumeDelta: 5`).
