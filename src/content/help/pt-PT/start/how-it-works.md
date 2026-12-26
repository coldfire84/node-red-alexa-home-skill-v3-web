---
title: Como funciona
summary: O que acontece entre "Alexa, liga o candeeiro" e o seu fluxo do Node-RED.
order: 1
source: 2
---

Este site liga a Alexa e o Google Home ao seu próprio Node-RED. Descreve aqui os seus dispositivos, associa a sua conta Alexa ou Google, e o Node-RED recebe cada comando como uma mensagem que o seu fluxo pode utilizar.

```sources
```

```diagram
voice | Fala | "Alexa, liga o candeeiro"
cloud | Alexa ou Google | Envia o comando para este site
server | Este site | Passa o comando ao seu Node-RED através de uma ligação segura
workflow | O seu fluxo | Recebe msg.command e msg.payload
light-bulb | O seu dispositivo | Liga-se e, a seguir, o seu fluxo pode comunicar o novo estado
```

## O que é necessário {#what-you-need}

- Node-RED, num servidor doméstico, num pequeno computador de placa única ou em qualquer computador que fique sempre ligado.
- A aplicação Alexa ou a aplicação Google Home no seu telemóvel.
- Algo para controlar: tomadas inteligentes, lâmpadas ou qualquer coisa com que o Node-RED consiga comunicar. Para começar, não precisa de qualquer hardware: o seu primeiro fluxo apenas mostra o comando no Node-RED.

## Os passos {#steps}

1. Crie e verifique a sua conta.
2. Adicione o seu primeiro dispositivo neste site.
3. Instale os nós do Node-RED e inicie sessão com a sua conta.
4. Ligue a Alexa, ou ligue o Google Home, ou ambos.
5. Crie o seu primeiro fluxo e experimente um comando de voz.

Cada passo demora poucos minutos. Pode adicionar o outro assistente mais tarde, a qualquer momento.
