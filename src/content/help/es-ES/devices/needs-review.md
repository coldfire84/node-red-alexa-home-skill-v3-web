---
title: «Requiere revisión»: qué significa y cómo resolverlo
summary: Los dispositivos guardados antes de las comprobaciones actuales pueden necesitar un cambio. Esta página indica cada problema y su solución.
order: 3
source: 1
contexts: needs-review-chip
related: devices/naming, troubleshoot/missing-device
---

Una etiqueta **Requiere revisión** junto a un dispositivo en **Mis dispositivos** significa que el dispositivo se guardó antes de que el sitio comprobara los dispositivos como lo hace ahora. La mayoría siguen funcionando. Algunos problemas dejan el dispositivo fuera de Alexa hasta que los resuelvas.

Elige la etiqueta para abrir el formulario del dispositivo en su lista de problemas. Puedes guardar otros cambios y resolver los problemas cuando te venga bien.

## Nombre {#friendlyName}

**Efecto:** un nombre con signos de puntuación distintos del apóstrofo (por ejemplo *Luz #2*) puede no llegar a Alexa, así que el dispositivo no aparece en la app de Alexa.

**Solución:** cámbiale el nombre usando solo letras, números, espacios y apóstrofos. Después usa el nombre nuevo con Alexa y actualiza las rutinas. Consulta [nombrar dispositivos](/help/devices/naming).

## Descripción {#description}

**Efecto:** Alexa necesita una descripción de 1 a 128 caracteres. Hasta que lo resuelvas, Alexa recibe una descripción acortada, o «Device controlled by Node-RED» si no hay ninguna.

**Solución:** escribe una descripción breve, como *Lámpara junto al sofá*.

## Tipo de dispositivo {#displayCategories}

**Efecto:** hasta que lo resuelvas, Alexa recibe el dispositivo como **Avanzado/otro**, un tipo que Google no admite.

**Solución:** elige de la lista el tipo más parecido.

## Interfaces {#capabilities}

**Efecto:** una interfaz que el sitio no conoce no hace nada; un dispositivo necesita al menos una que conozca.

**Solución:** elige al menos una interfaz de la lista.

## Modos del termostato {#thermostatModes}

**Efecto:** mientras no tenga Calor o Frío, Alexa recibe el termostato con Calor.

**Solución:** marca Calor, Frío o ambos.

## Escala de temperatura {#temperatureScale}

**Efecto:** mientras no haya una escala, Alexa y Google reciben Celsius.

**Solución:** elige Celsius o Fahrenheit.

## Rango de temperatura {#temperatureRange}

**Efecto:** Alexa y Google usan este rango para rechazar valores fuera de él, así que un mínimo por encima del máximo impide que funcione.

**Solución:** escribe un mínimo por debajo del máximo, o deja los dos vacíos.

## Rango de temperatura de color {#colorTemperatureRange}

**Efecto:** el rango indica a Alexa y Google qué tonos de blanco puede dar la luz. Los tonos de Alexa van de 2200 (blanco cálido) a 7000 (blanco frío).

**Solución:** escribe números enteros de 1000 a 10000, con el mínimo por debajo del máximo.

## Comprueba que ha funcionado {#check}

Al guardar, la etiqueta desaparece y el dispositivo se envía de nuevo a Alexa y Google en unos segundos.
