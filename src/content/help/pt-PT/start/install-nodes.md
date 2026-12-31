---
title: Instale os nós do Node-RED
summary: Adicione os nós ao Node-RED e inicie sessão com a sua conta.
order: 4
step: 3
source: 3
contexts: linking
---

## Instalar {#install}

1. No Node-RED, abra o menu principal (as três linhas no canto superior direito) e escolha **Manage palette**.
2. Abra o separador **Install** e pesquise `node-red-contrib-alexa-smart-home`.
3. Escolha **Install**. Os nós aparecem na paleta, no grupo **alexa**.

A versão 0.5.0 dos nós precisa do Node-RED 4.1 ou posterior e do Node.js 22.9 ou posterior.

Também os pode instalar a partir de um terminal. Execute `npm install node-red-contrib-alexa-smart-home` no diretório de utilizador do Node-RED (normalmente `~/.node-red`, ou `/data` no contentor Docker do Node-RED) e depois reinicie o Node-RED.

![A paleta do Node-RED, a pesquisar os nós e a instalá-los](/static/help/install-nodes.webp)

## Iniciar sessão {#sign-in}

1. Arraste um nó **alexa-smart-home-v3** para a sua área de trabalho e faça duplo clique nele.
2. Junto a **Account**, escolha o botão do lápis para adicionar uma conta.
3. Introduza o seu nome de utilizador [[username]] e a sua palavra-passe deste site. Escolha **Check account** para os testar: mostra quantos dispositivos a sua conta tem. Depois escolha **Add**.
4. Escolha o seu dispositivo na lista **Device**. Se acabou de o adicionar, utilize o botão de atualizar junto à lista.
5. Escolha **Done** e depois **Deploy**.

![As definições de conta do nó, com os campos de nome de utilizador e palavra-passe](/static/help/account-config.webp)

```tip
Deixe **MQTT Hostname** e **Web API Hostname** como estão. Adiciona a sua conta uma única vez e utiliza-a em todos os fluxos.
```

```warning
Proteja o editor do Node-RED com uma palavra-passe, como descreve [Securing Node-RED](https://nodered.org/docs/user-guide/runtime/securing-node-red), e não reencaminhe a porta dele (1880) a partir da internet. Quem conseguir abrir o editor pode controlar os seus dispositivos.
```

## Verifique se funcionou {#check}

Por baixo do nó vê um ponto verde e **connected**. Se indicar **disconnected**, consulte [O nó indica disconnected](/help/troubleshoot/node-disconnected).

## Atualizar {#update}

1. No Node-RED, abra o menu principal e escolha **Manage palette**.
2. No separador **Nodes**, encontre `node-red-contrib-alexa-smart-home` e escolha **update to** com o número da nova versão.
3. Reinicie o Node-RED quando lhe for pedido. A nova versão é executada depois do reinício.

Quando o Node-RED voltar a ligar-se, **Os meus dispositivos** mostra a nova versão em **Complemento**.
