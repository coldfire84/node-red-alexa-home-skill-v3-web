---
title: "Termostatos: temperatura y modo"
summary: Fija una temperatura objetivo y un modo, y muestra la temperatura de la habitación.
order: 4
source: 4
related: devices/types, state/report-state, reference/state-messages
---

**Tipo de dispositivo:** Termostato/climatización. **Interfaz:** Termostato. En un dispositivo nuevo, Sensor de temperatura se marca con él para informar de la temperatura de la habitación; desmárcalo si tu termostato no tiene sensor. Agrega Humedad para informar también de la humedad; Google muestra las dos. Elige los modos que tenga tu calefacción; Calor o Frío es obligatorio. Activa **Informar del estado**. Un termostato tiene una sola temperatura objetivo: no se admiten termostatos con temperaturas objetivo separadas para calor y frío.

Google muestra la humedad solo mientras el termostato informa de su modo, su temperatura objetivo y la temperatura de la habitación.

```warning
Un termostato en Fahrenheit que se usa con Google necesita la versión 0.6.0 de los nodos de Node-RED, que etiquetan las órdenes de Google con la escala del dispositivo.
```

## Qué puedes decir {#say}

```say
“Alexa, pon [[device|Termostato del pasillo]] a 21 grados”
“Alexa, sube la temperatura de [[device|Termostato del pasillo]]”
“Hey Google, pon [[device|Termostato del pasillo]] en modo calor”
```

## El flujo {#flow}

La función guarda la temperatura objetivo y el modo, informa de ellos como estado y los pasa al nodo debug: sustitúyelo por los nodos de tu calefacción. La fila de abajo informa de la temperatura de la habitación a partir de un sensor Tasmota.

```flow thermostats
```

## Impórtalo {#import}

1. Elige **Copiar flujo** y, en Node-RED, abre el menú principal y elige **Import**. Pega el flujo y elige **Import**.
2. Haz doble clic en cada nodo **alexa-smart-home-v3** (y en su nodo de estado), elige tu cuenta y tu dispositivo, y elige **Done**.
3. Elige tu broker MQTT en **tele/hall-sensor/SENSOR** y cámbialo por el topic de tu sensor.
4. Elige **Deploy**. Debajo del nodo del dispositivo ves **connected**.

## Qué llega a tu flujo {#messages}

| Dices | msg.command | msg.payload |
|---|---|---|
| “pon a 21 grados” | `SetTargetTemperature` | `21` |
| “sube la temperatura” (solo Alexa) | `AdjustTargetTemperature` | `1` o `-1` |
| “pon en modo calor” | `SetThermostatMode` | `HEAT`, `COOL`, `AUTO`, `ECO`, `OFF` u `ON` (solo Google) |

Las temperaturas llegan en la escala propia del dispositivo, desde Alexa y desde Google, con `msg.temperatureScale` en `CELSIUS` o `FAHRENHEIT`. El servicio convierte una petición en la otra escala, al medio grado Celsius o al grado Fahrenheit entero más cercano. Una temperatura fuera del rango definido para el dispositivo se rechaza antes de llegar a tu flujo. Un cambio también se comprueba una vez que el servicio conoce la temperatura objetivo, así que informa de ella desde tu flujo.

## El modo Encendido {#on}

Encendido es un modo de Google. Cuando Google enciende un termostato, tu flujo recibe `SetThermostatMode` con `ON`. Para Google significa “vuelve al modo que tenía antes de apagarse”. El nodo de estado no acepta `ON` como `thermostatMode`, así que no informes de él. Vuelve a poner tu calefacción en su último modo e informa de ese modo, por ejemplo `HEAT`. El flujo de arriba lo hace.
