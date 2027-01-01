---
title: "Cerraduras, escenas y multimedia"
summary: Cierra y abre cerraduras, activa escenas y controla televisores y receptores.
order: 7
source: 4
related: devices/rooms-and-pin, devices/types, reference/messages
---

## Escenas {#scenes}

**Tipo de dispositivo:** Actividad/escena. **Interfaz:** Escena. Una frase pone en marcha varias cosas a la vez.

```say
«Alexa, activa Noche de cine»
«Hey Google, activa Noche de cine»
```

```flow scenes
```

La orden es `Activate` con `msg.payload` `"ON"`. Las escenas no tienen estado: un nodo de estado las ignora.

### Apagar una escena {#scene-off}

Marca **Se puede apagar** en Actividad/escena para que se pueda decir «apaga» a la escena, a Alexa o a Google. Tu flujo recibe entonces `Deactivate` con `msg.payload` `"OFF"`. Tu flujo decide qué significa apagar, por ejemplo dejar las luces como estaban. Necesita la versión 0.5.0 de los nodos de Node-RED.

## Cerraduras {#locks}

**Tipo de dispositivo:** Cerradura inteligente. **Interfaz:** Cerradura. Las órdenes son `Lock` y `Unlock`, con el mismo texto en `msg.payload`. Informa de `{ "lock": "LOCKED" }` o `"UNLOCKED"` como estado.

Google necesita un PIN para las cerraduras: consulta [habitaciones y códigos PIN](/help/devices/rooms-and-pin). Las cerraduras no están disponibles en todos los países de Alexa.

## Televisores y receptores {#media}

**Tipo de dispositivo:** Multimedia o Altavoz. Elige las interfaces que tenga tu dispositivo:

| Interfaz | msg.command | msg.payload |
|---|---|---|
| Entrada | `SelectInput` | de `HDMI1` a `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Canal | `ChangeChannel`, `SkipChannels` | el número o el nombre, como texto: `"101"`, `"BBC 1"`; en `SkipChannels`, cuántos canales moverse: `1`, `-1` |
| Reproducción | `Play`, `Pause`, `Stop`, `Next` y otras | lo mismo que msg.command |
| Altavoz | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` o `-10`, `"ON"` o `"OFF"` |

La entrada, el canal, el volumen y el silencio funcionan con Alexa y Google. Google cambia de canal por número. La reproducción solo funciona con Alexa.

Altavoz (básico) no tiene `SetVolume`. Alexa y Google lo suben o lo bajan por pasos. Google también lo silencia, con la versión 0.5.0 de los nodos de Node-RED.

### Entradas {#inputs}

| Dices | msg.payload |
|---|---|
| «HDMI 1» a «HDMI 4» | `HDMI1` a `HDMI4` |
| «Phono» (Google también «record player») | `phono` |
| «Aux 1» (Google también «audio 1») | `audio1` |
| «Aux 2» (Google también «audio 2») | `audio2` |
| «Media player» (Google también «Chromecast») | `chromecast` |

Google recibe estos nombres solo en inglés. Informa de la entrada como estado con el mismo valor, por ejemplo `{ "input": "HDMI1" }`.
