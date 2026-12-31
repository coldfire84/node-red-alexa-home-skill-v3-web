---
title: Comandos lentos ou que falham
summary: O que a seção Atividade em Minha conta mostra e o que mudar.
order: 8
source: 2
contexts: troubleshoot
related: troubleshoot/not-responding, troubleshoot/node-disconnected, state/acknowledge
---

**Minha conta** tem uma seção **Atividade** com seus últimos 20 comandos e para onde vai o tempo de um comando médio. Os comandos devem ser respondidos em até 1 segundo. A Alexa para de esperar depois de cerca de 1,5 segundo e o Google Home depois de 2 segundos, então uma resposta lenta e uma que falhou muitas vezes têm a mesma causa.

## Para onde vai o tempo {#parts}

Um comando passa por três partes:

- **Retransmissão da Alexa:** a skill da Alexa repassa o comando para este serviço. É uma estimativa, e o Google Home não tem retransmissão.
- **Este serviço:** repassa o comando para o Node-RED e envia a resposta de volta.
- **Seu Node-RED e dispositivo:** do momento em que o comando sai deste serviço até a resposta do seu fluxo. Sua conexão com a internet, seu fluxo e o dispositivo fazem parte desta etapa.

## Quando a maior parte do tempo está no Node-RED {#node-red}

Este é o caso mais comum.

1. **Auto Acknowledge:** quando está ativado, o nó responde assim que o comando chega. Quando está desativado, a resposta espera pelo seu fluxo. Veja [confirmar comandos](/help/state/acknowledge).
2. **Etapas lentas no fluxo:** um fluxo que espera pelo dispositivo, ou chama outro serviço, antes de responder soma esse tempo a cada comando. Responda primeiro e depois faça a parte lenta.
3. **Conexão:** o Node-RED em uma conexão sobrecarregada ou instável, ou em um computador que entra em suspensão, responde tarde. Um exemplo comum é um Raspberry Pi no Wi-Fi com a economia de energia ativada.

## Resultados na lista {#results}

- **Sem resposta a tempo:** o nó não respondeu antes de a Alexa ou o Google Home pararem de esperar. Confira se o nó diz connected e se o seu fluxo responde.
- **Resposta tarde demais:** a resposta chegou depois que a Alexa parou de esperar. A Alexa já tinha dito que o dispositivo não está respondendo.
- **Node-RED offline:** o Node-RED não estava conectado quando o comando chegou, então o serviço respondeu na hora. Veja [O nó diz disconnected](/help/troubleshoot/node-disconnected).
- **Nenhum bridge tem este dispositivo:** o Node-RED está online, mas nenhum dos seus bridges tem um nó para este dispositivo, então o serviço respondeu na hora. Adicione um nó para ele no Node-RED ou exclua o dispositivo em **Meus dispositivos**.
- **Node-RED não responde:** vários comandos seguidos ficaram sem resposta, então o serviço responde na hora por alguns minutos. Ele tenta de novo uma vez por minuto.
- **Dispositivo não encontrado:** a Alexa ou o Google Home pediram um dispositivo que não está mais em **Meus dispositivos**. O serviço informa a eles que o dispositivo foi excluído. Se a Alexa ainda o mostrar, peça à Alexa para descobrir dispositivos.
- **Erro no Node-RED:** seu fluxo respondeu que o comando falhou.

## Por quanto tempo é mantido {#history}

As contagens diárias são mantidas por 30 dias. Os últimos 20 comandos ficam só na memória e são apagados quando o serviço reinicia. Veja a [Política de Privacidade](/privacy#account-history).
