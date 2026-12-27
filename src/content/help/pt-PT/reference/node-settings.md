---
title: Definições dos nós
summary: As definições dos nós de conta, de comandos, de estado e de resposta.
order: 3
source: 1
related: start/install-nodes, state/acknowledge
---

O pacote `node-red-contrib-alexa-smart-home` acrescenta quatro nós. Esta página descreve a versão 0.4.68.

| Nó | O que faz | Definições |
|---|---|---|
| Conta (configuração) | Inicia sessão no serviço | Username, Password, MQTT Hostname e Web API Hostname (deixe-os como estão), Context Store (um armazenamento em memória) |
| alexa-smart-home-v3 | Envia para o seu fluxo cada comando de um dispositivo | Account, Device, Auto Acknowledge |
| alexa-smart-home-v3-state | Comunica o estado de um dispositivo | Account, Device |
| alexa-smart-home-v3-resp | Responde a um comando quando Auto Acknowledge está desativado | nenhuma |

- Adicione a sua conta uma vez e utilize-a em todos os fluxos.
- Utilize um nó de comandos e um nó de estado por dispositivo.
- Depois de adicionar um dispositivo neste site, use o botão de atualizar junto à lista **Device** para o ver.
- Cada nó mostra **connected** ou **disconnected** por baixo.
