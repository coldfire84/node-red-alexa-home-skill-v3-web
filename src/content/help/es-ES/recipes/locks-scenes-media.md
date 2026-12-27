---
title: "Cerraduras, escenas y multimedia"
summary: Cierra y abre cerraduras, activa escenas y controla televisores y receptores.
order: 7
source: 1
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

La orden es `Activate` con `msg.payload` `"ON"`. Las escenas no tienen estado: no las conectes a un nodo de estado.

## Cerraduras {#locks}

**Tipo de dispositivo:** Cerradura inteligente. **Interfaz:** Cerradura. Las órdenes son `Lock` y `Unlock`, con el mismo texto en `msg.payload`. Informa de `{ "lock": "LOCKED" }` o `"UNLOCKED"` como estado.

Google necesita un PIN para las cerraduras: consulta [habitaciones y códigos PIN](/help/devices/rooms-and-pin). Las cerraduras no están disponibles en todos los países de Alexa.

## Televisores y receptores {#media}

**Tipo de dispositivo:** Multimedia o Altavoz. Elige las interfaces que tenga tu dispositivo:

| Interfaz | msg.command | msg.payload |
|---|---|---|
| Entrada | `SelectInput` | de `HDMI1` a `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Canal | `ChangeChannel` | el número o el nombre, como texto: `"101"`, `"BBC 1"` |
| Reproducción | `Play`, `Pause`, `Stop`, `Next` y otras | lo mismo que msg.command |
| Altavoz | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` o `-10`, `"ON"` o `"OFF"` |

La entrada, el canal, la reproducción y el silencio solo funcionan con Alexa; Google puede fijar y cambiar el volumen.
