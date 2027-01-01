---
title: Habitaciones y códigos PIN (Google)
summary: Sugiere una habitación a Google Home y pide un PIN antes de que Google abra una cerradura.
order: 4
source: 2
contexts: device-form
related: devices/types, start/connect-google
---

## Sugerencia de habitación {#room}

**Sugerencia de habitación para Google**, en el formulario del dispositivo, propone una habitación, como *Cocina*, cuando Google Home agrega el dispositivo. Puedes moverlo luego a otra habitación en la app Google Home. Alexa no la usa: en su lugar, pon el dispositivo en un grupo en la app de Alexa.

## Códigos PIN {#pin}

Activa **2FA de Google Home** y define un PIN para que Google lo pida antes de ejecutar una orden en el dispositivo. Una cerradura que controles con Google debe tener PIN.

- Google pregunta “¿Cuál es tu código de seguridad?” y tú dices el PIN.
- Alexa no usa este PIN. Configura los códigos de voz de las cerraduras en la app de Alexa.
- El PIN se queda en este sitio: no se envía a Google ni a Node-RED. El sitio lo comprueba cuando Google pide una orden.
- El PIN tiene de 4 a 8 dígitos. Un PIN definido antes de esta regla sigue funcionando hasta que lo cambies.
- Después de 5 PIN incorrectos para una cerradura en 15 minutos, o 20 en tu cuenta en un día, Google pausa los comandos que necesitan el PIN. Mis dispositivos indica cuándo vuelven a funcionar. Un PIN nuevo para la cerradura quita la pausa de inmediato.
