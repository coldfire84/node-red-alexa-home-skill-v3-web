---
title: "Sensores: temperatura, humidade, movimento e contacto"
summary: Envie as leituras dos sensores para a Alexa e o Google, para as perguntar ou para iniciar rotinas da Alexa.
order: 6
source: 4
related: state/report-state, reference/state-messages
---

**Tipos de dispositivo:** Sensor de temperatura/humidade, Sensor de movimento, Sensor de contacto, cada um com a interface do mesmo nome. Adicione a interface **Humidade** a um sensor de temperatura que também leia a humidade. Ative **Informar estado** em cada um.

Os sensores não recebem comandos: o seu fluxo envia as leituras para um nó de estado.

## O que pode dizer {#say}

```say
"Alexa, qual é a temperatura na sala?"
"Alexa, a Porta das Traseiras está aberta?"
```

A Amazon não indica nenhum pedido de voz para a humidade: a Alexa recebe a leitura, e a aplicação Alexa mostra-a com o dispositivo.

Um sensor de movimento ou de contacto também pode iniciar uma rotina da Alexa: na aplicação Alexa, crie uma rotina e escolha o sensor em **Smart Home** quando definir o que a inicia.

## No Google Home {#google}

O Google mostra os sensores de temperatura, humidade, movimento e contacto na aplicação Google Home, com as respetivas leituras. Um sensor de movimento aparece como ocupado ou não ocupado.

```say
"Ok Google, qual é a temperatura na sala?"
```

Um sensor novo só mostra uma leitura depois de o seu fluxo enviar uma. Até lá, o Google mostra-o como não pronto.

## O fluxo {#flow}

Três filas, uma por sensor. Cada uma escuta um tópico Tasmota e envia a leitura para o nó de estado desse sensor. Escolha um dispositivo diferente em cada nó de estado. A primeira fila envia também a humidade quando o sensor a lê.

```flow sensors
```

## O que enviar {#state}

| Sensor | Estado a enviar |
|---|---|
| Temperatura | `{ "temperature": 21.5 }` na escala do dispositivo |
| Humidade | `{ "humidity": 48 }`, a humidade relativa de 0 a 100 (precisa dos nós do Node-RED 0.6.0) |
| Movimento | `{ "motion": "DETECTED" }` ou `"NOT_DETECTED"` |
| Contacto | `{ "contact": "DETECTED" }` (aberto) ou `"NOT_DETECTED"` (fechado) |

A Amazon pede pelo menos 30 segundos entre o `DETECTED` e o `NOT_DETECTED` de um sensor de movimento (consulte [Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html)). Muitos sensores esperam esse tempo por si próprios. Se o seu deixar de detetar mais cedo, retenha o `NOT_DETECTED` no seu fluxo, por exemplo com um nó trigger.

Para a maioria das automatizações, o próprio Node-RED é mais rápido e fiável do que uma rotina da Alexa: utilize a Alexa quando quiser que ela fale ou que controle dispositivos que só a Alexa conhece.
