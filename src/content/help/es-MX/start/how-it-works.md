---
title: Cómo funciona
summary: Qué pasa entre “Alexa, enciende la lámpara” y tu flujo de Node-RED.
order: 1
source: 2
---

Este sitio conecta Alexa y Google Home con tu propio Node-RED. Aquí describes tus dispositivos, vinculas tu cuenta de Alexa o de Google, y Node-RED recibe cada orden como un mensaje con el que tu flujo puede actuar.

```sources
```

```diagram
voice | Tú hablas | “Alexa, enciende la lámpara”
cloud | Alexa o Google | Envía la orden a este sitio
server | Este sitio | La pasa a tu Node-RED mediante una conexión segura
workflow | Tu flujo | Recibe msg.command y msg.payload
light-bulb | Tu dispositivo | Se enciende, y tu flujo puede informar de su nuevo estado
```

## Qué necesitas {#what-you-need}

- Node-RED, en un servidor doméstico, una pequeña computadora de placa única o cualquier computadora que esté siempre encendida.
- La app de Alexa o la app Google Home en tu celular.
- Algo que controlar: contactos inteligentes, luces o cualquier cosa con la que Node-RED pueda comunicarse. Para empezar no necesitas ningún hardware: tu primer flujo solo muestra la orden en Node-RED.

## Los pasos {#steps}

1. Crea y verifica tu cuenta.
2. Agrega tu primer dispositivo en este sitio.
3. Instala los nodos de Node-RED e inicia sesión con tu cuenta.
4. Conecta Alexa, o conecta Google Home, o los dos.
5. Crea tu primer flujo y prueba una orden de voz.

Cada paso toma unos minutos. Puedes agregar el otro asistente más adelante, cuando quieras.
