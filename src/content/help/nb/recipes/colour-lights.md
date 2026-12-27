---
title: "Fargelys: farge og nyanser av hvitt"
summary: Velg en farge eller en nyanse av hvitt med navn, for pærer som støtter det.
order: 2
source: 1
related: recipes/lights, reference/messages
device: ColorController
---

**Enhetstype:** Lys/pære. **Grensesnitt:** Strøm, Lysstyrke, Farge, Fargetemperatur (velg dem pæren din har). For Fargetemperatur angir du området pæren din støtter, i kelvin.

## Dette kan du si {#say}

```say
"Alexa, set [[device]] to green"
"Alexa, set [[device]] to warm white"
"Hey Google, gjør [[device]] blå"
```

## Flyten {#flow}

```flow colour-lights
```

## Importer den {#import}

1. Velg **Kopier flyt**, åpne deretter hovedmenyen i Node-RED og velg **Import**. Lim inn og velg **Import**.
2. Dobbeltklikk på hver **alexa-smart-home-v3**-node (og statusnoden), velg kontoen din og enheten din, og velg deretter **Done**.
3. Dobbeltklikk på **Send to the bulb** og velg MQTT-brokeren din. Funksjonen sender til Tasmota-topic [[topic]], laget av navnet på enheten din. Hvis pæren bruker et annet topic, endrer du det i funksjonen.
4. Velg **Deploy**. Under noden for enheten ser du **connected**.

## Dette kommer fram i flyten din {#messages}

| Du sier | msg.command | msg.payload |
|---|---|---|
| "set to green" | `SetColor` | `{ "hue": 120, "saturation": 1, "brightness": 1 }` |
| "set to warm white" | `SetColorTemperature` | `2200` (kelvin) |
| "warmer", "cooler" (bare Alexa) | `DecreaseColorTemperature`, `IncreaseColorTemperature` | det samme som msg.command |

Alexas navngitte nyanser: warm white 2200, soft white 2700, white 4000, daylight 5500, cool white 7000.

```tip
Send farge eller fargetemperatur som status, ikke begge i samme oppdatering: den ene erstatter den andre.
```
