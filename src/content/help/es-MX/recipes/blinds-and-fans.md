---
title: "Persianas y ventiladores"
summary: Abre, cierra y coloca persianas; elige la velocidad de los ventiladores.
order: 5
source: 2
related: devices/types, reference/messages
---

**Tipo de dispositivo:** Persiana interior o Persiana exterior, o Ventilador. **Interfaz:** Rango (y Encendido en un ventilador). Funciona con Alexa y Google.

En las persianas, 0 es cerrada y 100 es abierta. En los ventiladores y otros dispositivos, el rango va de 0 a 10: bajo es 1, medio 5 y alto 10.

## Qué puedes decir {#say}

```say
“Alexa, abre [[device|Persiana de la sala]]”
“Alexa, pon [[device|Persiana de la sala]] a 50”
“Hey Google, cierra [[device|Persiana de la sala]]”
```

## El flujo {#flow}

Este flujo es para una persiana con un controlador de persianas Tasmota. Guarda la posición, para que “sube” y “baja” funcionen, e informa de la nueva posición como estado.

```flow blinds
```

## Impórtalo {#import}

1. Elige **Copiar flujo** y, en Node-RED, abre el menú principal y elige **Import**. Pega el flujo y elige **Import**.
2. Haz doble clic en cada nodo **alexa-smart-home-v3** (y en su nodo de estado), elige tu cuenta y tu dispositivo, y elige **Done**.
3. Elige tu broker MQTT en **Send to the blind**. La función envía al topic de Tasmota [[topic]], formado a partir del nombre de tu dispositivo. Si tu persiana usa otro topic, cámbialo en la función.
4. Elige **Deploy**. Debajo del nodo del dispositivo ves **connected**.

## Qué llega a tu flujo {#messages}

| Dices | msg.command | msg.payload |
|---|---|---|
| “abre”, “cierra”, “pon a 50” | `SetRangeValue` | `100`, `0`, `50` |
| “sube”, “baja” (solo Alexa) | `AdjustRangeValue` | `10` o `-10` |

## Ventiladores {#fans}

Con Google, la velocidad de un ventilador llega como texto, de `"S1"` a `"S10"`. Si la conectas directamente al nodo de estado, se informa como `rangeValue` de 1 a 10. En el estado que construye tu flujo, conviértela antes en un número. Si el ventilador tiene la interfaz Encendido, informa de un ventilador apagado con `power`, no con una velocidad de 0.
