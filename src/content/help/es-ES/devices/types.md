---
title: Tipos de dispositivo y qué admite cada asistente
summary: Elige el tipo y las interfaces adecuados, y mira qué hacen Alexa y Google con ellos.
order: 1
source: 7
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Cada dispositivo tiene un **tipo de dispositivo** (qué es) y una o más **interfaces** (qué puede hacer). El tipo decide el icono y las palabras que entienden los asistentes. Las interfaces deciden qué órdenes llegan a tu flujo.

Alexa recibe todas las interfaces. Google recibe las interfaces que tienen una función equivalente en Google, y solo en los tipos de dispositivo que Google admite. No necesitas dispositivos distintos para Alexa y para Google.

## Tipos de dispositivo {#types}

| Tipo de dispositivo | Alexa | Google | Sirve para |
|---|---|---|---|
| Luz/bombilla | Sí | Sí | Lámparas, bombillas, tiras LED |
| Enchufe inteligente | Sí | Sí | Cualquier aparato enchufado: ventiladores, estufas, hervidores |
| Interruptor inteligente | Sí | Sí | Interruptores de pared y relés |
| Ventilador | Sí | Sí | Ventiladores con velocidades |
| Persiana interior, Persiana exterior | Sí | Sí | Persianas, cortinas, toldos |
| Termostato/climatización | Sí | Sí | Calefacción, aire acondicionado |
| Cerradura inteligente | Sí | Sí | Cerraduras de puertas |
| Actividad/escena | Sí | Sí | Varios dispositivos a la vez («noche de cine») |
| Multimedia | Sí | Sí | Televisores, reproductores, receptores AV |
| Altavoz | Sí | Sí | Amplificadores y altavoces |
| Sensor de contacto | Sí | Sí | Puertas y ventanas |
| Sensor de movimiento | Sí | Sí | Detectores de movimiento |
| Sensor de temperatura/humedad | Sí | Sí | Temperatura y humedad de una habitación o del exterior |
| Avanzado/otro | Sí | No | Cualquier otra cosa (solo Alexa) |

## Interfaces {#interfaces}

| Interfaz | Qué puedes decir | Alexa | Google |
|---|---|---|---|
| Encendido | «Enciende la luz de la cocina» | Sí | Sí |
| Brillo | «Pon la luz del salón al 50 %», «Baja la luz del salón» | Sí | Fijar un nivel |
| Color | «Pon la luz del salón en verde» | Sí | Sí |
| Temperatura de color | «Pon la luz del salón en blanco cálido», «Hazla más fría» | Sí | Fijar un tono |
| Porcentaje | «Pon el ventilador del dormitorio al 50 %» | Sí | No |
| Rango | «Abre la persiana de la cocina», «Pon la velocidad del ventilador en 3» | Sí | Persianas, ventiladores y termostatos |
| Termostato | «Pon el termostato a 21 grados» | Sí | Sí |
| Cerradura | «Cierra la puerta principal» | Sí | Sí, con un PIN opcional |
| Escena | «Activa noche de cine» | Encender, y apagar si está activado | Encender, y apagar si está activado |
| Entrada | «Cambia la entrada del receptor AV a HDMI 1» | Sí | Sí |
| Canal | «Pon el canal 101 en la tele del salón» | Sí | Por número |
| Reproducción | «Pausa la tele de la cocina» | Sí | Pausar, reanudar, detener, siguiente, anterior |
| Altavoz | «Pon el volumen del receptor AV a 50» | Sí | Volumen y silencio |
| Altavoz (básico) | «Sube el volumen del receptor AV» | Sí | Subir y bajar el volumen, silencio |
| Sensor de contacto | «¿Está abierta la ventana de la cocina?» | Sí | Sí |
| Sensor de movimiento | Inicia una rutina de Alexa | Sí | Se muestra en la app de Google Home |
| Sensor de temperatura | «¿Qué temperatura hace en el salón?» | Sí | Sí |
| Sensor de humedad | Se muestra con el dispositivo; Alexa no indica ninguna petición de voz para él | Sí | Sí |

La versión 0.5.0 de los nodos de Node-RED pasa a tu flujo todas las órdenes de esta tabla, las envíe el asistente que las envíe. Consulta los [mensajes de cada interfaz](/help/reference/messages) para ver qué llega. Los nombres de las entradas están en [Televisores y receptores](/help/recipes/locks-scenes-media#inputs).

## Conviene saber {#notes}

- Los **termostatos** tienen una sola temperatura objetivo. No se admiten termostatos con temperaturas objetivo separadas para calor y frío. Necesitan el modo Calor o Frío (Alexa exige uno). Las temperaturas llegan a tu flujo en la escala del propio dispositivo, tanto desde Alexa como desde Google. Un termostato en Fahrenheit que uses con Google necesita la versión 0.6.0 de los nodos de Node-RED.
- **Rango** va de 0 (cerrada) a 100 (abierta) en las persianas, y de 0 a 10 en otros dispositivos, con bajo (1), medio (5) y alto (10).
- **Temperatura de color** necesita un rango en kelvin enteros de 1000 a 10000. Los tonos con nombre de Alexa van de 2200 (blanco cálido) a 7000 (blanco frío).
- **Mostrar como cortina en Google Home** (en Persiana interior) envía la persiana a Google como cortina, que acepta los mismos comandos. Alexa sigue recibiendo una persiana.
- **Altavoz (básico)** no se puede fijar en un volumen. Alexa y Google lo suben o lo bajan por pasos.
- **Se puede apagar** (en Actividad/escena) te permite decir «apaga» a una escena. Consulta [apagar una escena](/help/recipes/locks-scenes-media#scene-off).
- **Altavoz (básico)** con Google y **Se puede apagar** necesitan la versión 0.5.0 de los nodos de Node-RED. Se ofrecen cuando el servicio ha visto en tu cuenta un bridge con esa versión, y ninguno más antiguo.
- Los **sensores** no reciben órdenes. Activa Informar del estado y envía su estado desde tu flujo. Google muestra un sensor cuando el servicio le ha enviado tu lista de dispositivos, y su lectura cuando tu flujo ha informado de una.
- El rango de temperatura de un termostato también se envía a Google, así que Google solo ofrece temperaturas dentro de ese rango.
- **Humedad** se puede añadir a un sensor de temperatura o a un termostato. Necesita la versión 0.6.0 de los nodos de Node-RED, que envían `humidity` al servicio.
- Las funciones de Alexa varían según el país y el idioma. Amazon las detalla en su [lista de interfaces](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).

## Nombres en la documentación de Alexa y Google {#names}

Amazon y Google tienen cada uno su propio nombre para cada interfaz. Usa estos nombres para buscarlas en la documentación para desarrolladores de [Alexa](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html) y de [Google](https://developers.home.google.com/cloud-to-cloud/traits).

| Interfaz | Interfaz de Alexa | Trait de Google |
|---|---|---|
| Encendido | `Alexa.PowerController` | `OnOff` |
| Brillo | `Alexa.BrightnessController` | `Brightness` |
| Color | `Alexa.ColorController` | `ColorSetting` |
| Temperatura de color | `Alexa.ColorTemperatureController` | `ColorSetting` |
| Porcentaje | `Alexa.PercentageController` | ninguno |
| Rango | `Alexa.RangeController` | `OpenClose` (persianas), `FanSpeed` (ventiladores y termostatos) |
| Termostato | `Alexa.ThermostatController`, una sola temperatura objetivo | `TemperatureSetting` |
| Cerradura | `Alexa.LockController` | `LockUnlock` |
| Escena | `Alexa.SceneController` | `Scene` |
| Entrada | `Alexa.InputController` | `InputSelector` |
| Canal | `Alexa.ChannelController` | `Channel` |
| Reproducción | `Alexa.PlaybackController` | `TransportControl`, `MediaState` |
| Altavoz | `Alexa.Speaker` | `Volume` |
| Altavoz (básico) | `Alexa.StepSpeaker` | `Volume` (en un solo sentido, sin nivel de volumen) |
| Sensor de contacto | `Alexa.ContactSensor` | `OpenClose` |
| Sensor de movimiento | `Alexa.MotionSensor` | `OccupancySensing` |
| Sensor de temperatura | `Alexa.TemperatureSensor` | `TemperatureSetting` (temperatura de la habitación) |
| Sensor de humedad | `Alexa.HumiditySensor` | `HumiditySetting` (sensores), `TemperatureSetting` (termostatos) |
