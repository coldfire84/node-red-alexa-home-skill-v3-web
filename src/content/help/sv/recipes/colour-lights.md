---
title: "Färglampor: färg och nyanser av vitt"
summary: Ställ in en färg eller en nyans av vitt med namn, för lampor som stöder det.
order: 2
source: 1
related: recipes/lights, reference/messages
device: ColorController
---

**Enhetstyp:** Lampa/glödlampa. **Gränssnitt:** Ström, Ljusstyrka, Färg, Färgtemperatur (välj de som din lampa har). För Färgtemperatur anger du det intervall som din lampa stöder, i kelvin.

## Det du kan säga {#say}

```say
"Alexa, set [[device]] to green"
"Alexa, set [[device]] to warm white"
"Hey Google, gör [[device]] blå"
```

## Flödet {#flow}

```flow colour-lights
```

## Importera det {#import}

1. Välj **Kopiera flöde**, öppna sedan huvudmenyn i Node-RED och välj **Import**. Klistra in och välj **Import**.
2. Dubbelklicka på varje **alexa-smart-home-v3**-nod (och dess statusnod), välj ditt konto och din enhet och välj sedan **Done**.
3. Dubbelklicka på **Send to the bulb** och välj din MQTT-broker. Funktionen skickar till Tasmota-topicet [[topic]], som bildas av enhetens namn. Om din lampa använder ett annat topic, ändra det i funktionen.
4. Välj **Deploy**. Under enhetens nod ser du **connected**.

## Det som kommer fram i ditt flöde {#messages}

| Du säger | msg.command | msg.payload |
|---|---|---|
| "set to green" | `SetColor` | `{ "hue": 120, "saturation": 1, "brightness": 1 }` |
| "set to warm white" | `SetColorTemperature` | `2200` (kelvin) |
| "warmer", "cooler" (endast Alexa) | `DecreaseColorTemperature`, `IncreaseColorTemperature` | samma som msg.command |

Alexas namngivna nyanser: warm white 2200, soft white 2700, white 4000, daylight 5500, cool white 7000.

```tip
Skicka färg eller färgtemperatur som status, inte båda i samma uppdatering: den ena ersätter den andra.
```
