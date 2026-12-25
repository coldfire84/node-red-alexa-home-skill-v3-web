---
title: Tu primer flujo
summary: Mira cómo llega una orden de voz a Node-RED. No necesitas dispositivos inteligentes.
order: 7
step: 5
source: 1
---

Este flujo muestra cada orden en la barra lateral de depuración de Node-RED, para que puedas probarlo todo antes de conectar dispositivos reales.

```flow first-flow
```

## Impórtalo {#import}

1. Elige **Copiar flujo** aquí arriba.
2. En Node-RED, abre el menú principal y elige **Import**.
3. Pega el flujo y elige **Import**; después haz clic en tu espacio de trabajo para colocarlo.
4. Haz doble clic en el nodo **alexa-smart-home-v3**, elige tu cuenta y tu dispositivo, y elige **Done**.
5. Elige **Deploy**.

## Pruébalo {#try}

1. Abre la barra lateral de depuración en Node-RED (el ícono del insecto arriba a la derecha).
2. Di “Alexa, enciende [[device]]” o “Hey Google, enciende [[device]]”.
3. Aparece un mensaje en la barra lateral con `msg.command` igual a `TurnOn` y `msg.payload` igual a `"ON"`.

```check
Ya tienes una orden de voz que funciona. Ahora cambia el nodo de depuración por algo que controle un dispositivo real: las [recetas de flujos](/help/recipes) te muestran cómo.
```

Si no llega nada, consulta [Alexa dice que el dispositivo no responde](/help/troubleshoot/not-responding).
