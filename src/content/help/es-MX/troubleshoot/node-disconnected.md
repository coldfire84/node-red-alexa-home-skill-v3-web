---
title: El nodo dice disconnected
summary: Cuando Node-RED no puede conectarse al servicio.
order: 6
source: 3
related: start/install-nodes, troubleshoot/linking-fails
---

Los nodos de Node-RED se conectan al servicio con tu nombre de usuario y tu contraseña, por una conexión cifrada.

1. **¿Cuenta verificada?** Los nodos no pueden conectarse hasta que verifiques tu correo electrónico.
2. **Usuario y contraseña:** haz doble clic en el nodo, abre tu cuenta con el botón del lápiz y elige **Check account**. Te dice si el usuario y la contraseña funcionan, y cuántos dispositivos tiene la cuenta. Si cambiaste la contraseña en este sitio, escribe aquí la nueva.
3. **Nombres de host:** **MQTT Hostname** y **Web API Hostname** deben quedarse como están.
4. **Red:** Node-RED necesita salir a internet por el puerto 8883 (MQTT sobre TLS) y el 443 (HTTPS). La versión 0.5.0 de los nodos solo usa el puerto 8883 y comprueba el certificado del servidor. Si el puerto 8883 está bloqueado, los nodos no pueden conectarse. Las versiones anteriores pasaban al puerto 1883 sin cifrado, y la 0.5.0 nunca lo hace.
5. **Versiones:** la versión 0.5.0 de los nodos necesita Node-RED 4.1 o posterior y Node.js 22.9 o posterior. Con versiones anteriores, quédate en la versión 0.4.
6. **Comprueba tu contraseña:** abre [/api/v1/devices](/api/v1/devices) en el navegador e inicia sesión con tu usuario y tu contraseña. Deberías ver una página de texto con tus dispositivos. Si recibes un error, [restablece tu contraseña](/lost-password).

Si el servicio rechaza la conexión, el nodo muestra el motivo debajo, por ejemplo “refused: not authorized”. El registro de Node-RED muestra lo que hacen los nodos, incluida su versión cuando se conectan. Consulta [pedir ayuda](/help/troubleshoot/asking-for-help).
