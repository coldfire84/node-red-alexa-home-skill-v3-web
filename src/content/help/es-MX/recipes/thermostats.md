---
title: "Termostatos: temperatura y modo"
summary: Fija una temperatura objetivo y un modo, y muestra la temperatura de la habitación.
order: 4
source: 1
related: devices/types, state/report-state, reference/state-messages
---

**Tipo de dispositivo:** Termostato/climatización. **Interfaz:** Termostato (agrega Sensor de temperatura para informar de la temperatura de la habitación). Elige los modos que tenga tu calefacción; Calor o Frío es obligatorio. Activa **Informar del estado**.

```warning
Google siempre usa grados Celsius, sea cual sea la escala del dispositivo. Usa Celsius en un termostato que controles con Google.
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

Las órdenes de Alexa llevan también `msg.temperatureScale` (`CELSIUS` o `FAHRENHEIT`). Una temperatura fuera del rango definido para el dispositivo se rechaza antes de llegar a tu flujo; los cambios relativos no se comprueban, así que respeta en la función los límites de tu calefacción.
