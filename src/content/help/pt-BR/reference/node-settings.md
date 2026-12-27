---
title: "Configurações dos nós"
summary: As configurações dos nós de conta, comando, estado e resposta.
order: 3
source: 1
related: start/install-nodes, state/acknowledge
---

O pacote `node-red-contrib-alexa-smart-home` adiciona quatro nós. Esta página descreve a versão 0.4.68.

| Nó | O que faz | Configurações |
|---|---|---|
| Account (configuração) | Entra no serviço | Username, Password, MQTT Hostname e Web API Hostname (deixe como estão), Context Store (um armazenamento em memória) |
| alexa-smart-home-v3 | Envia cada comando de um dispositivo para o seu fluxo | Account, Device, Auto Acknowledge |
| alexa-smart-home-v3-state | Informa o estado de um dispositivo | Account, Device |
| alexa-smart-home-v3-resp | Responde a um comando quando Auto Acknowledge está desligado | nenhuma |

- Adicione sua conta uma vez e use-a em todos os fluxos.
- Use um nó de comando e um nó de estado por dispositivo.
- Depois de adicionar um dispositivo neste site, use o botão de atualizar ao lado da lista **Device** para vê-lo.
- Cada nó mostra **connected** ou **disconnected** embaixo.
