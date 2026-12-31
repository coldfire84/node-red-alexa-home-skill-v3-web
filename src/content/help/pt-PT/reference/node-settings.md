---
title: Definições dos nós
summary: As definições dos nós de conta, de comandos, de estado e de resposta.
order: 3
source: 2
related: start/install-nodes, state/acknowledge
---

O pacote `node-red-contrib-alexa-smart-home` acrescenta quatro nós. Esta página descreve a versão 0.5.0, que precisa do Node-RED 4.1 ou posterior e do Node.js 22.9 ou posterior. A caixa de edição de cada nó mostra a versão em baixo.

| Nó | O que faz | Definições |
|---|---|---|
| Conta (configuração) | Inicia sessão no serviço | Username, Password, MQTT Hostname e Web API Hostname (deixe-os como estão) |
| alexa-smart-home-v3 | Envia para o seu fluxo cada comando de um dispositivo | Account, Device, Auto Acknowledge, Topic (copiado para `msg.topic`) |
| alexa-smart-home-v3-state | Comunica o estado de um dispositivo | Account, Device |
| alexa-smart-home-v3-resp | Responde a um comando quando Auto Acknowledge está desativado | nenhuma |

- Adicione a sua conta uma vez e utilize-a em todos os fluxos.
- Nas definições da conta, **Check account** testa o nome de utilizador e a palavra-passe antes de fazer deploy. Mostra quantos dispositivos a conta tem, ou porque falhou o início de sessão.
- Utilize um nó de comandos e um nó de estado por dispositivo.
- A lista **Device** é carregada quando escolhe a conta. Depois de adicionar um dispositivo neste site, use o botão de atualizar junto à lista para o ver.
- Cada nó mostra **connected** ou **disconnected** por baixo.

A versão 0.5.0 não tem a definição Context Store nem uma definição para enviar o estado só dos dispositivos indicados. Os nós guardam em memória o último estado de cada dispositivo e só enviam o estado dos dispositivos da sua conta. Os fluxos feitos com versões anteriores continuam a funcionar.
