---
title: Pasar desde otro servicio
summary: Usa este servicio junto a otro y después pasa tus dispositivos.
order: 4
source: 1
related: start/how-it-works
---

Los nodos de este servicio y los de otros servicios parecidos pueden funcionar a la vez, así que puedes probar antes de cambiar.

1. Crea una cuenta aquí y sigue [Primeros pasos](/help/start).
2. Agrega aquí tus dispositivos. Mientras funcionen los dos servicios, ponles nombres distintos, para que Alexa sepa a cuál te refieres.
3. Revisa tus flujos: este servicio envía `msg.command` y `msg.payload` (consulta los [mensajes](/help/reference/messages)), los nodos de respuesta usan `msg.acknowledge` y los nodos de estado esperan `msg.payload.state`.
4. Sustituye los nodos del otro servicio por estos y, después, elimina los dispositivos del otro servicio y de la app de Alexa.

Los servicios no comparten datos: necesitas una cuenta nueva aquí y volver a definir tus dispositivos.
