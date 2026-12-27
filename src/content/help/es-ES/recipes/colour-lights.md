---
title: "Luces de color: color y tonos de blanco"
summary: Elige un color o un tono de blanco por su nombre, en las bombillas que lo admiten.
order: 2
source: 1
related: recipes/lights, reference/messages
device: ColorController
---

**Tipo de dispositivo:** Luz/bombilla. **Interfaces:** Encendido, Brillo, Color, Temperatura de color (elige las que tenga tu bombilla). Para Temperatura de color, indica el rango que admite tu bombilla, en kelvin.

## Qué puedes decir {#say}

```say
«Alexa, pon [[device]] en verde»
«Alexa, pon [[device]] en blanco cálido»
«Hey Google, pon [[device]] en azul»
```

## El flujo {#flow}

```flow colour-lights
```

## Impórtalo {#import}

1. Elige **Copiar flujo** y, en Node-RED, abre el menú principal y elige **Import**. Pega el flujo y elige **Import**.
2. Haz doble clic en cada nodo **alexa-smart-home-v3** (y en su nodo de estado), elige tu cuenta y tu dispositivo, y elige **Done**.
3. Haz doble clic en **Send to the bulb** y elige tu broker MQTT. La función envía al topic de Tasmota [[topic]], formado a partir del nombre de tu dispositivo. Si tu bombilla usa otro topic, cámbialo en la función.
4. Elige **Deploy**. Debajo del nodo del dispositivo ves **connected**.

## Qué llega a tu flujo {#messages}

| Dices | msg.command | msg.payload |
|---|---|---|
| «pon en verde» | `SetColor` | `{ "hue": 120, "saturation": 1, "brightness": 1 }` |
| «pon en blanco cálido» | `SetColorTemperature` | `2200` (kelvin) |
| «más cálida», «más fría» (solo Alexa) | `DecreaseColorTemperature`, `IncreaseColorTemperature` | lo mismo que msg.command |

Los tonos con nombre de Alexa: blanco cálido 2200, blanco suave 2700, blanco 4000, luz de día 5500, blanco frío 7000.

```tip
Informa del color o de la temperatura de color como estado, no de los dos en la misma actualización: uno sustituye al otro.
```
