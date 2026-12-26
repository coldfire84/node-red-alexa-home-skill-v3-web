---
title: "Contactos e interruptores: encender y apagar"
summary: Controla un contacto o interruptor inteligente, y mantén las apps al día cuando alguien presiona su botón.
order: 3
source: 1
related: state/report-state, guides/mqtt-tasmota
device: PowerController
---

**Tipo de dispositivo:** Contacto inteligente o Interruptor inteligente. **Interfaz:** Encendido. Funciona con Alexa y Google. Activa **Informar del estado** en el dispositivo.

## Qué puedes decir {#say}

```say
“Alexa, apaga [[device]]”
“Hey Google, enciende [[device]]”
```

## El flujo {#flow}

La fila de arriba envía las órdenes al contacto. La de abajo escucha los informes del propio contacto, así que cuando alguien presiona el botón del contacto, Alexa y Google también muestran el nuevo estado. Es lo que se llama una actualización fuera de banda.

```flow plugs
```

## Impórtalo {#import}

1. Elige **Copiar flujo** y, en Node-RED, abre el menú principal y elige **Import**. Pega el flujo y elige **Import**.
2. Haz doble clic en cada nodo **alexa-smart-home-v3** (y en su nodo de estado), elige tu cuenta y tu dispositivo, y elige **Done**.
3. Elige tu broker MQTT en los dos nodos MQTT. El flujo usa el topic de Tasmota [[topic]], formado a partir del nombre de tu dispositivo. Si tu contacto usa otro topic, cámbialo en la función y en el nodo **mqtt in**.
4. Elige **Deploy**. Debajo del nodo del dispositivo ves **connected**.

## Qué llega a tu flujo {#messages}

| Dices | msg.command | msg.payload |
|---|---|---|
| “enciende” | `TurnOn` | `"ON"` |
| “apaga” | `TurnOff` | `"OFF"` |
