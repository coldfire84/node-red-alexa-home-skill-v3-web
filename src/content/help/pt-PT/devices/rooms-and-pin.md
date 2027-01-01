---
title: Divisões e códigos PIN (Google)
summary: Sugira uma divisão ao Google Home e peça um PIN antes de o Google destrancar uma porta.
order: 4
source: 2
contexts: device-form
related: devices/types, start/connect-google
---

## Sugestão de divisão {#room}

**Sugestão de divisão do Google**, no formulário do dispositivo, sugere uma divisão, como *Cozinha*, quando o Google Home adiciona o dispositivo. Pode mudar o dispositivo para outra divisão na aplicação Google Home. A Alexa não a utiliza: em vez disso, coloque o dispositivo num grupo na aplicação Alexa.

## Códigos PIN {#pin}

Ative **2FA do Google Home** e defina um PIN para que o Google o peça antes de executar um comando no dispositivo. Uma fechadura controlada com o Google tem de ter um PIN.

- O Google pergunta "Qual é o seu código de segurança?" e o utilizador diz o PIN.
- A Alexa não utiliza este PIN. Configure códigos de voz para fechaduras na aplicação Alexa.
- O PIN fica neste site: não é enviado ao Google nem ao Node-RED. O site verifica-o quando o Google pede um comando.
- O PIN tem de 4 a 8 dígitos. Um PIN definido antes desta regra continua a funcionar até o alterar.
- Após 5 PINs errados para uma fechadura em 15 minutos, ou 20 na sua conta num dia, o Google coloca em pausa os comandos que precisam do PIN. Os meus dispositivos indica quando voltam a funcionar. Um PIN novo para a fechadura retira a pausa de imediato.
