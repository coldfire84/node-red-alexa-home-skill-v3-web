---
title: "Sensores: temperatura, movimento e contato"
summary: Envie as leituras dos sensores para a Alexa, para perguntar por elas ou iniciar rotinas da Alexa.
order: 6
source: 2
related: state/report-state, reference/state-messages
---

**Tipos de dispositivo:** Sensor de temperatura, Sensor de movimento, Sensor de contato, cada um com a interface de mesmo nome. Ative **Informar estado** em cada um. O Google não recebe esses sensores.

Sensores não recebem comandos: o seu fluxo envia as leituras deles a um nó de estado.

## O que você pode falar {#say}

```say
"Alexa, qual é a temperatura na sala?"
"Alexa, Porta dos Fundos está aberta?"
```

Um sensor de movimento ou de contato também pode iniciar uma rotina da Alexa: no app Alexa, crie uma rotina e escolha o sensor em **Smart Home** quando definir o que a inicia.

## O fluxo {#flow}

Três linhas, uma por sensor. Cada uma escuta um tópico do Tasmota e envia a leitura ao nó de estado daquele sensor. Escolha um dispositivo diferente em cada nó de estado.

```flow sensors
```

## O que enviar {#state}

| Sensor | Estado a enviar |
|---|---|
| Temperatura | `{ "temperature": 21.5 }` na escala do dispositivo |
| Movimento | `{ "motion": "DETECTED" }` ou `"NOT_DETECTED"` |
| Contato | `{ "contact": "DETECTED" }` (aberto) ou `"NOT_DETECTED"` (fechado) |

A Amazon pede pelo menos 30 segundos entre o `DETECTED` de um sensor de movimento e o `NOT_DETECTED` dele (veja [Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html)). Muitos sensores já esperam esse tempo sozinhos. Se o seu volta ao normal antes, segure o `NOT_DETECTED` no seu fluxo, por exemplo com um nó trigger.

Na maioria das automações, o próprio Node-RED é mais rápido e confiável que uma rotina da Alexa: use a Alexa quando quiser que ela fale ou para controlar dispositivos que só a Alexa conhece.
