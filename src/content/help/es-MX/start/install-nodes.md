---
title: Instala los nodos de Node-RED
summary: Agrega los nodos a Node-RED e inicia sesión con tu cuenta.
order: 4
step: 3
source: 2
contexts: linking
---

## Instalar {#install}

1. En Node-RED, abre el menú principal (las tres líneas de arriba a la derecha) y elige **Manage palette**.
2. Abre la pestaña **Install** y busca `node-red-contrib-alexa-smart-home`.
3. Elige **Install**. Los nodos aparecen en la paleta, en el grupo **alexa**.

![La paleta de Node-RED, buscando los nodos e instalándolos](/static/help/install-nodes.webp)

## Iniciar sesión {#sign-in}

1. Arrastra un nodo **alexa-smart-home-v3** a tu espacio de trabajo y haz doble clic en él.
2. Junto a **Account**, elige el botón del lápiz para agregar una cuenta.
3. Ingresa tu nombre de usuario [[username]] y tu contraseña de este sitio, y elige **Add**.
4. Elige tu dispositivo en la lista **Device**. Si lo acabas de agregar, usa el botón de actualizar que hay junto a la lista.
5. Elige **Done** y después **Deploy**.

![La configuración de cuenta del nodo, con los campos de nombre de usuario y contraseña](/static/help/account-config.webp)

```tip
Deja **MQTT Hostname** y **Web API Hostname** como están. Agregas tu cuenta una sola vez y la usas en todos tus flujos.
```

## Comprueba que funcionó {#check}

Debajo del nodo ves un punto verde y **connected**. Si dice **disconnected**, consulta [El nodo dice disconnected](/help/troubleshoot/node-disconnected).

## Actualizar {#update}

1. En Node-RED, abre el menú principal y elige **Manage palette**.
2. En la pestaña **Nodes**, busca `node-red-contrib-alexa-smart-home` y elige **update to** con el nuevo número de versión.
3. Reinicia Node-RED cuando te lo pida. La nueva versión se ejecuta después del reinicio.

Cuando Node-RED se vuelva a conectar, **Mis dispositivos** mostrará la nueva versión en **Complemento**.
