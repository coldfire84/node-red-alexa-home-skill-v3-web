---
title: "Farvelys: farve og nuancer af hvid"
summary: Indstil en farve eller en nuance af hvid ved navn, til pærer, der understøtter det.
order: 2
source: 1
related: recipes/lights, reference/messages
device: ColorController
---

**Enhedstype:** Lys/pære. **Grænseflader:** Tænd/sluk, Lysstyrke, Farve, Farvetemperatur (vælg dem, din pære har). Til Farvetemperatur angiver du det interval, din pære understøtter, i kelvin.

## Det kan du sige {#say}

```say
"Alexa, set [[device]] to green"
"Alexa, set [[device]] to warm white"
"Hey Google, gør [[device]] blå"
```

## Flowet {#flow}

```flow colour-lights
```

## Importér det {#import}

1. Vælg **Kopiér flow**, åbn derefter hovedmenuen i Node-RED, og vælg **Import**. Indsæt, og vælg **Import**.
2. Dobbeltklik på hver **alexa-smart-home-v3**-node (og dens status-node), vælg din konto og din enhed, og vælg derefter **Done**.
3. Dobbeltklik på **Send to the bulb**, og vælg din MQTT-broker. Funktionen sender til Tasmota-topic [[topic]], som er dannet ud fra din enheds navn. Hvis din pære bruger et andet topic, så ret det i funktionen.
4. Vælg **Deploy**. Under enhedens node ser du **connected**.

## Det, der kommer frem i dit flow {#messages}

| Du siger | msg.command | msg.payload |
|---|---|---|
| "set to green" | `SetColor` | `{ "hue": 120, "saturation": 1, "brightness": 1 }` |
| "set to warm white" | `SetColorTemperature` | `2200` (kelvin) |
| "warmer", "cooler" (kun Alexa) | `DecreaseColorTemperature`, `IncreaseColorTemperature` | det samme som msg.command |

Alexas navngivne nuancer: warm white 2200, soft white 2700, white 4000, daylight 5500, cool white 7000.

```tip
Send farve eller farvetemperatur som status, ikke begge i samme opdatering: den ene erstatter den anden.
```
