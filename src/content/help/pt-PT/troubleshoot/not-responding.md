---
title: A Alexa diz que o dispositivo não está a responder
summary: Verificações por ordem, para um dispositivo ou para todos.
order: 1
source: 3
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

Primeiro, delimite o problema.

- **Todos os dispositivos pararam?** Comece pelas verificações 1 a 3, sobre a conta e a ligação do Node-RED.
- **Só um dispositivo?** Comece pelas verificações 4 a 6, sobre o fluxo desse dispositivo.
- **Nunca funcionou?** Volte a seguir os [Primeiros passos](/help/start), passo a passo.

## 1. Verifique se o nó está ligado {#connected}

No Node-RED, veja por baixo de qualquer nó **alexa-smart-home-v3**. Deve indicar **connected** com um ponto verde. Caso contrário, consulte [O nó indica disconnected](/help/troubleshoot/node-disconnected).

## 2. Verifique se o comando chega ao Node-RED {#debug}

Adicione um nó **debug** a seguir ao nó **alexa-smart-home-v3** do dispositivo, configure-o para mostrar a mensagem completa e faça deploy. Repita o comando de voz e observe a barra lateral de depuração.

- Se chegar uma mensagem, o serviço e o nó estão a funcionar. Passe à verificação 4.
- Se não chegar nenhuma mensagem, passe à verificação 3.

## 3. Verifique se a conta está associada {#linked}

Abra a aplicação Alexa ou Google Home e verifique se a skill ou o serviço continuam associados. Se alterou a palavra-passe ou removeu as ligações, volte a associar: [Ligue a Alexa](/help/start/connect-alexa) ou [Ligue o Google Home](/help/start/connect-google).

## 4. Verifique se o nó confirma o comando {#acknowledge}

Com **Auto Acknowledge** desativado, o seu fluxo tem de responder em 2 segundos, ou a Alexa diz que o dispositivo não está a responder. Volte a ativá-lo, ou consulte [confirmar comandos](/help/state/acknowledge).

## 5. Verifique a opção Informar estado {#report-state}

Se **Informar estado** estiver ativo mas o seu fluxo nunca enviar o estado, a Alexa pode mostrar o dispositivo como não estando a responder. Envie o estado ou desative Informar estado. Consulte [comunicar o estado](/help/state/report-state).

## 6. Verifique o nome do dispositivo {#renamed}

A Alexa usa o novo nome alguns segundos depois de guardar. Verifique se o nome que diz corresponde ao nome em **Os meus dispositivos** e atualize as rotinas que usavam o antigo.

## Se continuar sem funcionar {#still}

Verifique se atingiu um [limite](/help/troubleshoot/limits) e, a seguir, consulte [pedir ajuda](/help/troubleshoot/asking-for-help).
