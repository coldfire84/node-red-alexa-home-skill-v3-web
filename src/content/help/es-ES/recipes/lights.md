---
title: "Luces: encender, apagar y brillo"
summary: Enciende y apaga una luz, ajusta su brillo y muestra su estado en las apps de Alexa y Google.
order: 1
source: 4
related: recipes/colour-lights, state/report-state, devices/types
device: BrightnessController
---

**Tipo de dispositivo:** Luz/bombilla. **Interfaces:** Encendido, Brillo. Funciona con Alexa y Google. Activa **Informar del estado** en el dispositivo.

## Qué puedes decir {#say}

```say
«Alexa, enciende [[device]]»
«Hey Google, pon [[device]] al 40 por ciento»
«Alexa, baja [[device]]»
```

## El flujo {#flow}

La función convierte cada orden en un mensaje para una luz con firmware Tasmota, enviado por MQTT. Para otro tipo de luz, cambia la función, o sustitúyela junto con el nodo MQTT por los nodos de tu luz.

```flow lights
```

## Impórtalo {#import}

1. Elige **Copiar flujo** y, en Node-RED, abre el menú principal y elige **Import**. Pega el flujo y elige **Import**.
2. Haz doble clic en cada nodo **alexa-smart-home-v3** (y en su nodo de estado), elige tu cuenta y tu dispositivo, y elige **Done**.
3. Haz doble clic en **Send to the light** y elige tu broker MQTT. La función envía al topic de Tasmota [[topic]], formado a partir del nombre de tu dispositivo. Si tu luz usa otro topic, cámbialo en la función.
4. Elige **Deploy**. Debajo del nodo del dispositivo ves **connected**.

## Qué llega a tu flujo {#messages}

| Dices | msg.command | msg.payload |
|---|---|---|
| «enciende» | `TurnOn` | `"ON"` |
| «apaga» | `TurnOff` | `"OFF"` |
| «pon al 40 por ciento» | `SetBrightness` | `40` |
| «sube», «baja» (solo Alexa) | `AdjustBrightness` | `25` o `-25` |

Cada mensaje lleva también `msg.name` (el nombre del dispositivo) y `msg.acknowledge`. Consulta los [mensajes de cada interfaz](/help/reference/messages).

## Mostrar el estado de la luz {#state}

El flujo envía cada orden también al nodo de estado, así que las apps de Alexa y Google muestran la luz encendida o apagada y con el brillo que pediste. Para «sube» y «baja», el nodo de estado suma el cambio al último brillo del que informó. Con la versión 0.6.0 de los nodos de Node-RED conserva ese brillo cuando haces un deploy, y después de arrancar Node-RED usa el último brillo que tiene el servicio, una vez que tiene la lista de dispositivos. Cuando puedas, informa desde tu flujo del brillo real de la luz (consulta [informar del estado](/help/state/report-state)).
