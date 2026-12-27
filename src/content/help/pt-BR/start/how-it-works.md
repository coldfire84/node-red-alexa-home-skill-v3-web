---
title: Como funciona
summary: O que acontece entre "Alexa, ligue a luminária" e o seu fluxo do Node-RED.
order: 1
source: 2
---

Este site conecta a Alexa e o Google Home ao seu próprio Node-RED. Você descreve seus dispositivos aqui, vincula sua conta da Alexa ou do Google, e o Node-RED recebe cada comando como uma mensagem que o seu fluxo pode usar.

```sources
```

```diagram
voice | Você fala | "Alexa, ligue a luminária"
cloud | Alexa ou Google | Envia o comando para este site
server | Este site | Repassa o comando ao seu Node-RED por uma conexão segura
workflow | Seu fluxo | Recebe msg.command e msg.payload
light-bulb | Seu dispositivo | Liga, e depois o seu fluxo pode informar o novo estado
```

## Do que você precisa {#what-you-need}

- Node-RED, em um servidor doméstico, um pequeno computador de placa única ou qualquer computador que fique sempre ligado.
- O app Alexa ou o app Google Home no seu celular.
- Algo para controlar: tomadas inteligentes, lâmpadas ou qualquer coisa com que o Node-RED consiga se comunicar. Para começar, você não precisa de nenhum hardware: seu primeiro fluxo só mostra o comando no Node-RED.

## Os passos {#steps}

1. Crie e verifique sua conta.
2. Adicione seu primeiro dispositivo neste site.
3. Instale os nós do Node-RED e entre com a sua conta.
4. Conecte a Alexa, ou conecte o Google Home, ou os dois.
5. Monte seu primeiro fluxo e teste um comando de voz.

Cada passo leva poucos minutos. Você pode adicionar o outro assistente quando quiser.
