---
title: A aplicação mostra o estado errado
summary: Quando a aplicação da Alexa ou do Google mostra uma luz desligada quando está ligada, ou uma temperatura antiga.
order: 3
source: 1
related: state/report-state, reference/state-messages
---

As aplicações mostram o último estado que o seu fluxo comunicou. Se estiver errado, o fluxo não está a comunicar uma alteração.

1. **Informar estado está ativo** no dispositivo? Consulte [comunicar o estado](/help/state/report-state).
2. **O nó de estado recebe a alteração?** Adicione um nó debug antes do nó de estado. As alterações feitas no próprio dispositivo (o botão, um temporizador) precisam de uma atualização fora de banda a partir do seu fluxo.
3. **A mensagem está no formato certo?** Tem de ser `msg.payload.state` com os nomes e valores certos. Consulte as [mensagens de estado](/help/reference/state-messages). Procure avisos na barra lateral de depuração do Node-RED.
4. **`msg.acknowledge` é true?** Com Auto Acknowledge desativado, os comandos chegam com `false` e o respetivo estado não é comunicado.
5. **Alterações relativas:** "aumenta" ou "aumenta a temperatura" não são convertidas em estado. Comunique antes o valor resultante.
6. **O mesmo valor duas vezes:** uma atualização idêntica à anterior é descartada, por isso pequenas alterações repetidas podem perder-se. Comunique o resultado (`volume: 40`), não uma alteração (`volumeDelta: 5`).
