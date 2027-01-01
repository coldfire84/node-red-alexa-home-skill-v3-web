---
title: "Sensores: temperatura, humedad, movimiento y contacto"
summary: Envía las lecturas de los sensores a Alexa y Google, para preguntarlas o para iniciar rutinas de Alexa.
order: 6
source: 4
related: state/report-state, reference/state-messages
---

**Tipos de dispositivo:** Sensor de temperatura/humedad, Sensor de movimiento, Sensor de contacto, cada uno con la interfaz del mismo nombre. Agrega la interfaz **Humedad** a un sensor de temperatura que también lea la humedad. Activa **Informar del estado** en cada uno.

Los sensores no reciben órdenes: tu flujo envía sus lecturas a un nodo de estado.

## Qué puedes decir {#say}

```say
“Alexa, ¿qué temperatura hace en la sala?”
“Alexa, ¿está abierta la puerta trasera?”
```

Amazon no incluye ninguna petición por voz para la humedad: Alexa recibe la lectura, y la app de Alexa la muestra con el dispositivo.

Un sensor de movimiento o de contacto también puede iniciar una rutina de Alexa: en la app de Alexa, crea una rutina y elige el sensor en **Smart Home** cuando indiques qué la inicia.

## En Google Home {#google}

Google muestra los sensores de temperatura, humedad, movimiento y contacto en la app de Google Home, con sus lecturas. Un sensor de movimiento aparece como ocupado o no ocupado.

```say
“Hey Google, ¿qué temperatura hace en la sala?”
```

Un sensor nuevo solo muestra una lectura cuando tu flujo ha enviado una. Hasta entonces, Google lo muestra como no listo.

## El flujo {#flow}

Tres filas, una por sensor. Cada una escucha un topic de Tasmota y envía la lectura al nodo de estado de ese sensor. Elige un dispositivo distinto en cada nodo de estado. La primera fila envía también la humedad cuando el sensor la lee.

```flow sensors
```

## Qué enviar {#state}

| Sensor | Estado que enviar |
|---|---|
| Temperatura | `{ "temperature": 21.5 }` en la escala del dispositivo |
| Humedad | `{ "humidity": 48 }`, la humedad relativa de 0 a 100 (necesita los nodos de Node-RED 0.6.0) |
| Movimiento | `{ "motion": "DETECTED" }` o `"NOT_DETECTED"` |
| Contacto | `{ "contact": "DETECTED" }` (abierto) o `"NOT_DETECTED"` (cerrado) |

Amazon pide al menos 30 segundos entre el `DETECTED` de un sensor de movimiento y su `NOT_DETECTED` (consulta [Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html)). Muchos sensores ya esperan ese tiempo por sí solos. Si el tuyo se despeja antes, retén `NOT_DETECTED` en tu flujo, por ejemplo con un nodo trigger.

Para la mayoría de las automatizaciones, el propio Node-RED es más rápido y confiable que una rutina de Alexa: usa Alexa cuando quieras que hable o que controle dispositivos que solo Alexa conoce.
