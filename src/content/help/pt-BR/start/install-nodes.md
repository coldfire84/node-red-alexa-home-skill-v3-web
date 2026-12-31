---
title: Instale os nós do Node-RED
summary: Adicione os nós ao Node-RED e entre com a sua conta.
order: 4
step: 3
source: 3
contexts: linking
---

## Instalar {#install}

1. No Node-RED, abra o menu principal (as três linhas no canto superior direito) e escolha **Manage palette**.
2. Abra a aba **Install** e pesquise `node-red-contrib-alexa-smart-home`.
3. Escolha **Install**. Os nós aparecem na paleta, no grupo **alexa**.

A versão 0.5.0 dos nós precisa do Node-RED 4.1 ou mais recente e do Node.js 22.9 ou mais recente.

Você também pode instalá-los por um terminal. Rode `npm install node-red-contrib-alexa-smart-home` no diretório de usuário do Node-RED (normalmente `~/.node-red`, ou `/data` no contêiner Docker do Node-RED) e depois reinicie o Node-RED.

![A paleta do Node-RED, pesquisando os nós e instalando-os](/static/help/install-nodes.webp)

## Entrar {#sign-in}

1. Arraste um nó **alexa-smart-home-v3** para a sua área de trabalho e clique duas vezes nele.
2. Ao lado de **Account**, escolha o botão de lápis para adicionar uma conta.
3. Informe seu nome de usuário [[username]] e sua senha deste site. Escolha **Check account** para testá-los: ele mostra quantos dispositivos a sua conta tem. Depois escolha **Add**.
4. Escolha seu dispositivo na lista **Device**. Se você acabou de adicioná-lo, use o botão de atualizar ao lado da lista.
5. Escolha **Done** e depois **Deploy**.

![As configurações de conta do nó, com os campos de nome de usuário e senha](/static/help/account-config.webp)

```tip
Deixe **MQTT Hostname** e **Web API Hostname** como estão. Você adiciona sua conta uma vez só e a usa em todos os fluxos.
```

```warning
Proteja o editor do Node-RED com uma senha, como explica [Securing Node-RED](https://nodered.org/docs/user-guide/runtime/securing-node-red), e não libere a porta dele (1880) para a internet. Qualquer pessoa que consiga abrir o editor pode controlar os seus dispositivos.
```

## Confira se funcionou {#check}

Embaixo do nó aparece um ponto verde e **connected**. Se aparecer **disconnected**, veja [O nó diz disconnected](/help/troubleshoot/node-disconnected).

## Atualizar {#update}

1. No Node-RED, abra o menu principal e escolha **Manage palette**.
2. Na aba **Nodes**, encontre `node-red-contrib-alexa-smart-home` e escolha **update to** com o número da nova versão.
3. Reinicie o Node-RED quando ele pedir. A nova versão roda depois da reinicialização.

Quando o Node-RED se reconectar, **Meus dispositivos** mostra a nova versão em **Complemento**.
