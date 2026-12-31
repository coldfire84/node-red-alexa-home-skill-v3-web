---
title: Comandos lentos ou que falham
summary: O que a secção Atividade em A minha conta mostra e o que alterar.
order: 8
source: 2
contexts: troubleshoot
related: troubleshoot/not-responding, troubleshoot/node-disconnected, state/acknowledge
---

**A minha conta** tem uma secção **Atividade** com os seus últimos 20 comandos e onde é gasto o tempo de um comando médio. Os comandos devem ser respondidos em 1 segundo. A Alexa deixa de esperar ao fim de cerca de 1,5 segundos e o Google Home ao fim de 2 segundos, por isso uma resposta lenta e uma que falhou têm muitas vezes a mesma causa.

## Onde é gasto o tempo {#parts}

Um comando passa por três partes:

- **Retransmissão da Alexa:** a skill da Alexa transmite o comando a este serviço. É uma estimativa, e o Google Home não tem retransmissão.
- **Este serviço:** transmite o comando ao Node-RED e devolve a resposta.
- **O seu Node-RED e dispositivo:** desde que o comando sai deste serviço até à resposta do seu fluxo. A sua ligação à internet, o seu fluxo e o dispositivo fazem todos parte desta etapa.

## Quando a maior parte do tempo está no Node-RED {#node-red}

Este é o caso habitual.

1. **Auto Acknowledge:** quando está ativado, o nó responde assim que o comando chega. Quando está desativado, a resposta espera pelo seu fluxo. Consulte [confirmar comandos](/help/state/acknowledge).
2. **Passos lentos no fluxo:** um fluxo que espera pelo dispositivo, ou chama outro serviço, antes de responder acrescenta esse tempo a cada comando. Responda primeiro e faça depois a parte lenta.
3. **Ligação:** o Node-RED numa ligação sobrecarregada ou instável, ou num computador que entra em suspensão, responde tarde. Um exemplo comum é um Raspberry Pi em Wi-Fi com a poupança de energia ativada.

## Resultados na lista {#results}

- **Sem resposta a tempo:** o nó não respondeu antes de a Alexa ou o Google Home deixarem de esperar. Verifique se o nó indica connected e se o seu fluxo responde.
- **Resposta demasiado tarde:** chegou uma resposta depois de a Alexa ter deixado de esperar. A Alexa já tinha dito que o dispositivo não responde.
- **Node-RED offline:** o Node-RED não estava ligado quando o comando chegou, por isso o serviço respondeu de imediato. Consulte [O nó indica disconnected](/help/troubleshoot/node-disconnected).
- **Nenhum bridge tem este dispositivo:** o Node-RED está online, mas nenhum dos seus bridges tem um nó para este dispositivo, por isso o serviço respondeu de imediato. Adicione um nó para ele no Node-RED ou elimine o dispositivo em **Os meus dispositivos**.
- **Node-RED não responde:** vários comandos seguidos ficaram sem resposta, por isso o serviço responde de imediato durante alguns minutos. Volta a tentar uma vez por minuto.
- **Dispositivo não encontrado:** a Alexa ou o Google Home pediram um dispositivo que já não está em **Os meus dispositivos**. O serviço indica-lhes que foi eliminado. Se a Alexa ainda o mostrar, peça à Alexa para detetar dispositivos.
- **Erro no Node-RED:** o seu fluxo respondeu que o comando falhou.

## Durante quanto tempo é guardado {#history}

As contagens diárias são guardadas durante 30 dias. Os últimos 20 comandos ficam apenas em memória e são apagados quando o serviço é reiniciado. Consulte a [Política de Privacidade](/privacy#account-history).
