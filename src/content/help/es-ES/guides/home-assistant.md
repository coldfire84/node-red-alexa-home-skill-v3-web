---
title: Home Assistant
summary: Usa Alexa y Google Home con los dispositivos que ya controlas en Home Assistant, a través de Node-RED y sus nodos de Home Assistant.
order: 3
source: 1
related: guides/zigbee2mqtt, guides/mqtt-tasmota, state/report-state
---

Si tus dispositivos ya funcionan en [Home Assistant](https://www.home-assistant.io/), Node-RED puede pasarles las órdenes de voz. Node-RED está en medio: el nodo de este servicio recibe una orden y un nodo de Home Assistant la ejecuta. Home Assistant no se conecta a este servicio.

```note
Sigues añadiendo cada dispositivo aquí, en **Mis dispositivos**, con el nombre que vas a decir. El flujo enlaza ese dispositivo con una entidad de Home Assistant, como `light.lounge_lamp`.
```

## Qué necesitas {#need}

- Node-RED con los nodos de Home Assistant. Lo más sencillo es el complemento de Node-RED en Home Assistant, que ya trae configurada la conexión con Home Assistant. Si Node-RED se ejecuta en otro sitio, instala `node-red-contrib-home-assistant-websocket` desde la paleta y añade la dirección de tu Home Assistant y un token de acceso de larga duración en los ajustes de su servidor.
- Los nodos de este servicio en el mismo Node-RED: consulta [Instala los nodos de Node-RED](/help/start/install-nodes).
- Un dispositivo aquí para cada entidad que quieras controlar. Esta guía usa una Luz/bombilla con Encendido y Brillo.

## Cómo funciona el flujo {#shape}

```diagram
voice | Tú hablas | «Hey Google, pon [[device|Lámpara del salón]] al 40 por ciento»
workflow | El nodo de tu dispositivo | Envía msg.command SetBrightness y msg.payload 40
gear | Una función | Elige la acción de Home Assistant y sus datos
house | Nodo Action | Llama a light.turn_on en la entidad de Home Assistant
light-bulb | Nodo Events: state | Ve el cambio de la entidad e informa de su estado
```

El flujo tiene dos filas. La fila de arriba lleva las órdenes a Home Assistant. La de abajo vigila la entidad, para que las apps de Alexa y Google muestren también los cambios hechos en Home Assistant o en el interruptor.

## Los nodos {#nodes}

- **alexa-smart-home-v3**: recibe las órdenes para tu dispositivo.
- **function** (Orden a Home Assistant): convierte cada orden en un `msg.payload` con `action` y `data`.
- **Action** (nodos de Home Assistant): pon en **Entity** tu luz, por ejemplo `light.lounge_lamp`, y deja **Action** vacío: lo aporta la función.
- **Events: state** (nodos de Home Assistant): pon en **Entity** la misma luz.
- **function** (Estado desde Home Assistant): convierte el estado de la entidad en `power` y `brightness`.
- **alexa-smart-home-v3-state**: envía ese estado a Alexa y Google.

La primera función:

```js
// Turns commands into Home Assistant actions for a light
switch (msg.command) {
  case 'TurnOn':
    return { payload: { action: 'light.turn_on' } };
  case 'TurnOff':
    return { payload: { action: 'light.turn_off' } };
  case 'SetBrightness':
    return { payload: { action: 'light.turn_on', data: { brightness_pct: msg.payload } } };
  case 'AdjustBrightness':
    // Alexa only: "brighter" or "dim"
    return { payload: { action: 'light.turn_on', data: { brightness_step_pct: msg.payload } } };
}
return null;
```

La segunda función. El nodo **Events: state** pone el estado, `on` u `off`, en `msg.payload`, y la entidad completa en `msg.data.new_state`; Home Assistant da el brillo de 0 a 255:

```js
// The light changed in Home Assistant: tell Alexa and Google
const state = { power: msg.payload === 'on' ? 'ON' : 'OFF' };
const level = msg.data && msg.data.new_state && msg.data.new_state.attributes.brightness;
if (typeof level === 'number') state.brightness = Math.round(level / 2.55);
return { payload: { state }, acknowledge: true };
```

## Créalo {#build}

1. Coloca un nodo **alexa-smart-home-v3**, un nodo **function** y un nodo **Action** de la sección Home Assistant de la paleta, y conéctalos en fila.
2. Debajo, coloca un nodo **Events: state**, un nodo **function** y un nodo **alexa-smart-home-v3-state**, y conéctalos en fila.
3. Pega las dos funciones de arriba en los nodos function.
4. Haz doble clic en cada nodo de este servicio, elige tu cuenta y tu dispositivo, y elige **Done**. En los dos nodos de Home Assistant, elige tu servidor y tu luz.
5. Elige **Deploy**. Debajo del nodo del dispositivo ves **connected**.

## Pruébalo {#example}

Di «Hey Google, pon [[device|Lámpara del salón]] al 40 por ciento».

1. El nodo del dispositivo envía `msg.command` `SetBrightness` con `msg.payload` `40`.
2. La función pasa esto al nodo **Action**:

```json
{ "action": "light.turn_on", "data": { "brightness_pct": 40 } }
```

3. Home Assistant enciende la luz al 40 %, y su estado pasa a ser `on` con un brillo de 102.
4. El nodo **Events: state** ve el cambio, y la segunda función envía `{ "power": "ON", "brightness": 40 }` al nodo de estado. Las apps de Alexa y Google muestran la luz encendida al 40 %.

```check
Apaga la luz en Home Assistant: en pocos segundos las apps de Alexa y Google la muestran apagada. Si no es así, comprueba que los dos nodos de Home Assistant usan la misma entidad y que **Informar del estado** está activado para el dispositivo aquí.
```

## Otras entidades {#other}

Los interruptores y enchufes usan `switch.turn_on` y `switch.turn_off`; las coberturas (persianas) usan `cover.set_cover_position` con `position`; las entidades de climatización usan `climate.set_temperature` con `temperature`. Home Assistant muestra cada acción y sus datos en **Herramientas para desarrolladores**, y después **Acciones**. Consulta [mensajes de estado](/help/reference/state-messages) para ver los nombres que acepta el nodo de estado.
