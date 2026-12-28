---
title: El nodo dice disconnected
summary: Cuando Node-RED no puede conectarse al servicio.
order: 6
source: 1
related: start/install-nodes, troubleshoot/linking-fails
---

Los nodos de Node-RED se conectan al servicio con tu nombre de usuario y tu contraseña, por una conexión cifrada.

1. **¿Cuenta verificada?** Los nodos no pueden conectarse hasta que verifiques tu correo electrónico.
2. **Usuario y contraseña:** haz doble clic en el nodo, abre tu cuenta con el botón del lápiz y vuelve a escribirlos. Si cambiaste la contraseña en este sitio, escribe aquí la nueva.
3. **Nombres de host:** **MQTT Hostname** y **Web API Hostname** deben quedarse como están.
4. **Red:** Node-RED necesita salir a internet por el puerto 8883 (MQTT sobre TLS) y el 443 (HTTPS). Si el puerto 8883 está bloqueado, la versión 0.4.68 de los nodos pasa al puerto 1883 sin cifrado. Para mantener la conexión cifrada, permite el 8883 y bloquea el 1883.
5. **Comprueba tu contraseña:** abre [/api/v1/devices](/api/v1/devices) en el navegador e inicia sesión con tu usuario y tu contraseña. Deberías ver una página de texto con tus dispositivos. Si recibes un error, [restablece tu contraseña](/lost-password).

El registro de Node-RED muestra lo que hacen los nodos, incluida su versión. Consulta [pedir ayuda](/help/troubleshoot/asking-for-help).
