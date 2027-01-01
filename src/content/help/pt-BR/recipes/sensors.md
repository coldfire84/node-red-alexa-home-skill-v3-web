---
title: "Sensores: temperatura, umidade, movimento e contato"
summary: Envie as leituras dos sensores para a Alexa e o Google, para perguntar por elas ou iniciar rotinas da Alexa.
order: 6
source: 4
related: state/report-state, reference/state-messages
---

**Tipos de dispositivo:** Sensor de temperatura/umidade, Sensor de movimento, Sensor de contato, cada um com a interface de mesmo nome. Adicione a interface **Umidade** a um sensor de temperatura que também mede a umidade. Ative **Informar estado** em cada um.

Sensores não recebem comandos: o seu fluxo envia as leituras deles a um nó de estado.

## O que você pode falar {#say}

```say
"Alexa, qual é a temperatura na sala?"
"Alexa, Porta dos Fundos está aberta?"
```

A Amazon não lista nenhum pedido de voz para umidade: a Alexa recebe a leitura, e o app Alexa a mostra junto com o dispositivo.

Um sensor de movimento ou de contato também pode iniciar uma rotina da Alexa: no app Alexa, crie uma rotina e escolha o sensor em **Smart Home** quando definir o que a inicia.

## No Google Home {#google}

O Google mostra sensores de temperatura, umidade, movimento e contato no app Google Home, com as leituras deles. Um sensor de movimento aparece como ocupado ou não ocupado.

```say
"Ok Google, qual é a temperatura na sala?"
```

Um sensor novo só mostra uma leitura depois que o seu fluxo envia uma. Até lá, o Google mostra o sensor como não pronto.

## O fluxo {#flow}

Três linhas, uma por sensor. Cada uma escuta um tópico do Tasmota e envia a leitura ao nó de estado daquele sensor. Escolha um dispositivo diferente em cada nó de estado. A primeira linha envia também a umidade quando o sensor a mede.

```flow sensors
```

## O que enviar {#state}

| Sensor | Estado a enviar |
|---|---|
| Temperatura | `{ "temperature": 21.5 }` na escala do dispositivo |
| Umidade | `{ "humidity": 48 }`, a umidade relativa de 0 a 100 (precisa dos nós do Node-RED 0.6.0) |
| Movimento | `{ "motion": "DETECTED" }` ou `"NOT_DETECTED"` |
| Contato | `{ "contact": "DETECTED" }` (aberto) ou `"NOT_DETECTED"` (fechado) |

A Amazon pede pelo menos 30 segundos entre o `DETECTED` de um sensor de movimento e o `NOT_DETECTED` dele (veja [Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html)). Muitos sensores já esperam esse tempo sozinhos. Se o seu volta ao normal antes, segure o `NOT_DETECTED` no seu fluxo, por exemplo com um nó trigger.

Na maioria das automações, o próprio Node-RED é mais rápido e confiável que uma rotina da Alexa: use a Alexa quando quiser que ela fale ou para controlar dispositivos que só a Alexa conhece.
