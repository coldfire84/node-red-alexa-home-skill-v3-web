---
title: "Sensores: temperatura, movimento e contacto"
summary: Envie as leituras dos sensores para a Alexa, para as perguntar ou para iniciar rotinas da Alexa.
order: 6
source: 1
related: state/report-state, reference/state-messages
---

**Tipos de dispositivo:** Sensor de temperatura, Sensor de movimento, Sensor de contacto, cada um com a interface do mesmo nome. Ative **Informar estado** em cada um. O Google não recebe estes sensores.

Os sensores não recebem comandos: o seu fluxo envia as leituras para um nó de estado.

## O que pode dizer {#say}

```say
"Alexa, qual é a temperatura na sala?"
"Alexa, a Porta das Traseiras está aberta?"
```

Um sensor de movimento ou de contacto também pode iniciar uma rotina da Alexa: na aplicação Alexa, crie uma rotina e escolha o sensor em **Smart Home** quando definir o que a inicia.

## O fluxo {#flow}

Três filas, uma por sensor. Cada uma escuta um tópico Tasmota e envia a leitura para o nó de estado desse sensor. Escolha um dispositivo diferente em cada nó de estado.

```flow sensors
```

## O que enviar {#state}

| Sensor | Estado a enviar |
|---|---|
| Temperatura | `{ "temperature": 21.5 }` na escala do dispositivo |
| Movimento | `{ "motion": "DETECTED" }` ou `"NOT_DETECTED"` |
| Contacto | `{ "contact": "DETECTED" }` (aberto) ou `"NOT_DETECTED"` (fechado) |

Para a maioria das automatizações, o próprio Node-RED é mais rápido e fiável do que uma rotina da Alexa: utilize a Alexa quando quiser que ela fale ou que controle dispositivos que só a Alexa conhece.
