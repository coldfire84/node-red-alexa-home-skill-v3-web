---
title: "Sensores: temperatura, movimiento y contacto"
summary: Envía las lecturas de los sensores a Alexa, para preguntarlas o para iniciar rutinas de Alexa.
order: 6
source: 2
related: state/report-state, reference/state-messages
---

**Tipos de dispositivo:** Sensor de temperatura, Sensor de movimiento, Sensor de contacto, cada uno con la interfaz del mismo nombre. Activa **Informar del estado** en cada uno. Google no recibe estos sensores.

Los sensores no reciben órdenes: tu flujo envía sus lecturas a un nodo de estado.

## Qué puedes decir {#say}

```say
“Alexa, ¿qué temperatura hace en la sala?”
“Alexa, ¿está abierta la puerta trasera?”
```

Un sensor de movimiento o de contacto también puede iniciar una rutina de Alexa: en la app de Alexa, crea una rutina y elige el sensor en **Smart Home** cuando indiques qué la inicia.

## El flujo {#flow}

Tres filas, una por sensor. Cada una escucha un topic de Tasmota y envía la lectura al nodo de estado de ese sensor. Elige un dispositivo distinto en cada nodo de estado.

```flow sensors
```

## Qué enviar {#state}

| Sensor | Estado que enviar |
|---|---|
| Temperatura | `{ "temperature": 21.5 }` en la escala del dispositivo |
| Movimiento | `{ "motion": "DETECTED" }` o `"NOT_DETECTED"` |
| Contacto | `{ "contact": "DETECTED" }` (abierto) o `"NOT_DETECTED"` (cerrado) |

Amazon pide al menos 30 segundos entre el `DETECTED` de un sensor de movimiento y su `NOT_DETECTED` (consulta [Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html)). Muchos sensores ya esperan ese tiempo por sí solos. Si el tuyo se despeja antes, retén `NOT_DETECTED` en tu flujo, por ejemplo con un nodo trigger.

Para la mayoría de las automatizaciones, el propio Node-RED es más rápido y confiable que una rutina de Alexa: usa Alexa cuando quieras que hable o que controle dispositivos que solo Alexa conoce.
