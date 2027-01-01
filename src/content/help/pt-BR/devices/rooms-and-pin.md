---
title: "Cômodos e códigos PIN (Google)"
summary: Sugira um cômodo ao Google Home e exija um PIN antes de o Google destrancar uma porta.
order: 4
source: 2
contexts: device-form
related: devices/types, start/connect-google
---

## Sugestão de cômodo {#room}

**Sugestão de cômodo do Google**, no formulário do dispositivo, sugere um cômodo, como *Cozinha*, quando o Google Home adiciona o dispositivo. Você ainda pode mudar o dispositivo de cômodo no app Google Home. A Alexa não usa essa sugestão: coloque o dispositivo em um grupo no app Alexa.

## Códigos PIN {#pin}

Ative **2FA do Google Home** e defina um PIN para que o Google peça esse código antes de executar um comando no dispositivo. Uma fechadura controlada pelo Google precisa ter PIN.

- O Google pergunta qual é o seu código de segurança e você fala o PIN.
- A Alexa não usa esse PIN. Configure os códigos de voz para fechaduras no app Alexa.
- O PIN fica neste site: ele não é enviado ao Google nem ao Node-RED. O site confere o PIN quando o Google pede um comando.
- O PIN tem de 4 a 8 dígitos. Um PIN definido antes desta regra continua funcionando até você mudá-lo.
- Depois de 5 PINs errados para uma fechadura em 15 minutos, ou 20 na sua conta em um dia, o Google pausa os comandos que precisam do PIN. Meus dispositivos mostra quando eles voltam a funcionar. Um PIN novo para a fechadura tira a pausa na hora.
