---
title: "A Alexa diz que o dispositivo não está respondendo"
summary: Verificações em ordem, para um dispositivo ou para todos.
order: 1
source: 4
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

Primeiro, descubra o tamanho do problema.

- **Todos os dispositivos pararam?** Comece pelas verificações 1 a 3, sobre a conta e a conexão do Node-RED.
- **Só um dispositivo?** Comece pelas verificações 4 a 7, sobre o fluxo desse dispositivo.
- **Nunca funcionou?** Refaça os [Primeiros passos](/help/start) desde o início.

## 1. Verifique se o nó está conectado {#connected}

No Node-RED, olhe embaixo de qualquer nó **alexa-smart-home-v3**. Ele deve mostrar **connected** com um ponto verde. Se não mostrar, veja [O nó diz disconnected](/help/troubleshoot/node-disconnected).

## 2. Verifique se o comando chega ao Node-RED {#debug}

Adicione um nó **debug** depois do nó **alexa-smart-home-v3** do dispositivo, configure-o para mostrar a mensagem completa e faça o deploy. Dê o comando de voz de novo e observe a barra lateral de depuração.

- Se chegar uma mensagem, o serviço e o nó estão funcionando. Vá para a verificação 4.
- Se não chegar nenhuma mensagem, vá para a verificação 3.

## 3. Verifique se a conta está vinculada {#linked}

Abra o app Alexa ou Google Home e confira se a skill ou o serviço continua vinculado. Se você mudou sua senha ou removeu as conexões, vincule de novo: [Conecte a Alexa](/help/start/connect-alexa) ou [Conecte o Google Home](/help/start/connect-google).

## 4. Verifique se o nó confirma o comando {#acknowledge}

Com **Auto Acknowledge** desligado, o seu fluxo precisa responder em até 1 segundo. A Alexa para de esperar depois de cerca de 1,5 segundo e o Google depois de 2 segundos, e então diz que o dispositivo não está respondendo. Ligue de novo, ou veja [confirmar comandos](/help/state/acknowledge).

## 5. Verifique a opção Informar estado {#report-state}

Se **Informar estado** estiver ativado mas o seu fluxo nunca enviar estado, a Alexa pode mostrar o dispositivo como sem resposta. Envie o estado, ou desative Informar estado. Veja [informar estado](/help/state/report-state).

## 6. Verifique o nome do dispositivo {#renamed}

A Alexa usa o novo nome alguns segundos depois que você salva. Confira se o nome que você fala é o mesmo de **Meus dispositivos** e atualize as rotinas que usavam o antigo.

## 7. Verifique o seu próprio broker MQTT {#local-broker}

Se os seus dispositivos usam MQTT, o broker da sua rede doméstica (o Mosquitto, por exemplo) precisa estar rodando. Se ele estiver fora do ar, o comando chega ao Node-RED mas não ao dispositivo. Olhe embaixo dos seus nós **mqtt in** e **mqtt out**: eles mostram **connected** enquanto o broker está no ar.

## Se ainda não funcionar {#still}

Leia o log do Node-RED. Os nós registram ali o que fazem, com avisos que dizem o que deu errado. Ele fica no terminal onde o Node-RED roda ou, com Docker, rode `docker logs -f` com o nome do seu contêiner do Node-RED.

Veja se você atingiu um [limite](/help/troubleshoot/limits) e depois veja [pedir ajuda](/help/troubleshoot/asking-for-help).
