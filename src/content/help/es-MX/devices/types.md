---
title: Tipos de dispositivo y qué admite cada asistente
summary: Elige el tipo y las interfaces adecuados, y mira qué hacen Alexa y Google con ellos.
order: 1
source: 2
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Cada dispositivo tiene un **tipo de dispositivo** (qué es) y una o más **interfaces** (qué puede hacer). El tipo decide el icono y las palabras que entienden los asistentes. Las interfaces deciden qué órdenes llegan a tu flujo.

Alexa recibe todas las interfaces. Google recibe las interfaces que tienen una función equivalente en Google, y solo en los tipos de dispositivo que Google admite. No necesitas dispositivos distintos para Alexa y para Google.

## Tipos de dispositivo {#types}

| Tipo de dispositivo | Alexa | Google | Sirve para |
|---|---|---|---|
| Luz/foco | Sí | Sí | Lámparas, focos, tiras LED |
| Contacto inteligente | Sí | Sí | Cualquier aparato conectado: ventiladores, calentadores, teteras eléctricas |
| Interruptor inteligente | Sí | Sí | Interruptores de pared y relés |
| Ventilador | Sí | Sí | Ventiladores con velocidades |
| Persiana interior, Persiana exterior | Sí | Sí | Persianas, cortinas, toldos |
| Termostato/climatización | Sí | Sí | Calefacción, aire acondicionado |
| Cerradura inteligente | Sí | Sí | Cerraduras de puertas |
| Actividad/escena | Sí | Sí | Varios dispositivos a la vez (“noche de cine”) |
| Multimedia | Sí | Sí | Televisores, reproductores, receptores AV |
| Bocina | Sí | Sí | Amplificadores y bocinas |
| Sensor de contacto | Sí | No | Puertas y ventanas |
| Sensor de movimiento | Sí | No | Detectores de movimiento |
| Sensor de temperatura | Sí | No | Temperatura de una habitación o del exterior |
| Avanzado/otro | Sí | No | Cualquier otra cosa (solo Alexa) |

## Interfaces {#interfaces}

| Interfaz | Qué puedes decir | Alexa | Google |
|---|---|---|---|
| Encendido | “Enciende la luz de la cocina” | Sí | Sí |
| Brillo | “Pon la luz de la sala al 50%”, “Baja la luz de la sala” | Sí | Fijar un nivel |
| Color | “Pon la luz de la sala en verde” | Sí | Sí |
| Temperatura de color | “Pon la luz de la sala en blanco cálido”, “Hazla más fría” | Sí | Fijar un tono |
| Porcentaje | “Pon el ventilador de la recámara al 50%” | Sí | No |
| Rango | “Abre la persiana de la cocina”, “Pon la velocidad del ventilador en 3” | Sí | Persianas, ventiladores y termostatos |
| Termostato | “Pon el termostato a 21 grados” | Sí | Sí |
| Cerradura | “Cierra la puerta principal” | Sí | Sí, con un PIN opcional |
| Escena | “Activa noche de cine” | Sí | Sí |
| Entrada | “Cambia la entrada del receptor AV a HDMI 1” | Sí | No llega a Node-RED |
| Canal | “Pon el canal 101 en la tele de la sala” | Sí | No llega a Node-RED |
| Reproducción | “Pausa la tele de la cocina” | Sí | No |
| Bocina | “Pon el volumen del receptor AV a 50” | Sí | Solo el volumen |
| Bocina (básica) | “Sube el volumen del receptor AV” | Sí | No |
| Sensor de contacto | “¿Está abierta la ventana de la cocina?” | Sí | No |
| Sensor de movimiento | Inicia una rutina de Alexa | Sí | No |
| Sensor de temperatura | “¿Qué temperatura hace en la sala?” | Sí | No |

“No llega a Node-RED”: el servicio recibe estas órdenes de Google, pero los nodos de Node-RED actuales (versión 0.4.68) no las pasan a tu flujo y muestran en su lugar el aviso “Google Assistant command unsupported!”. Para ellas, usa Alexa.

## Conviene saber {#notes}

- Los **termostatos** necesitan el modo Calor o Frío (Alexa exige uno). Google siempre usa grados Celsius, sea cual sea la escala que elijas, así que usa Celsius en un termostato que controles con Google.
- **Rango** va de 0 (cerrada) a 100 (abierta) en las persianas, y de 0 a 10 en otros dispositivos, con bajo (1), medio (5) y alto (10).
- **Temperatura de color** necesita un rango en kelvin enteros de 1000 a 10000. Los tonos con nombre de Alexa van de 2200 (blanco cálido) a 7000 (blanco frío).
- Los **sensores** no reciben órdenes. Activa Informar del estado y envía su estado desde tu flujo.
- Las funciones de Alexa varían según el país y el idioma. Amazon las detalla en su [lista de interfaces](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).
