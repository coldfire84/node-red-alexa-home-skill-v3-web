---
title: "Configurações dos nós"
summary: As configurações dos nós de conta, comando, estado e resposta.
order: 3
source: 2
related: start/install-nodes, state/acknowledge
---

O pacote `node-red-contrib-alexa-smart-home` adiciona quatro nós. Esta página descreve a versão 0.5.0, que precisa do Node-RED 4.1 ou mais recente e do Node.js 22.9 ou mais recente. A janela de edição de cada nó mostra a versão na parte de baixo.

| Nó | O que faz | Configurações |
|---|---|---|
| Account (configuração) | Entra no serviço | Username, Password, MQTT Hostname e Web API Hostname (deixe como estão) |
| alexa-smart-home-v3 | Envia cada comando de um dispositivo para o seu fluxo | Account, Device, Auto Acknowledge, Topic (copiado para `msg.topic`) |
| alexa-smart-home-v3-state | Informa o estado de um dispositivo | Account, Device |
| alexa-smart-home-v3-resp | Responde a um comando quando Auto Acknowledge está desligado | nenhuma |

- Adicione sua conta uma vez e use-a em todos os fluxos.
- Nas configurações da conta, **Check account** testa o nome de usuário e a senha antes do deploy. Ele mostra quantos dispositivos a conta tem, ou por que a entrada falhou.
- Use um nó de comando e um nó de estado por dispositivo.
- A lista **Device** carrega quando você escolhe a conta. Depois de adicionar um dispositivo neste site, use o botão de atualizar ao lado da lista para vê-lo.
- Cada nó mostra **connected** ou **disconnected** embaixo.

A versão 0.5.0 não tem a configuração Context Store nem uma configuração para enviar estado só de dispositivos de uma lista. Os nós guardam na memória o último estado de cada dispositivo e só enviam estado de dispositivos da sua conta. Fluxos feitos com versões anteriores continuam funcionando.
