---
title: "Värivalot: väri ja valkoisen sävyt"
summary: Aseta väri tai valkoisen sävy nimellä lampuille, jotka tukevat sitä.
order: 2
source: 1
related: recipes/lights, reference/messages
device: ColorController
---

**Laitetyyppi:** Valo / lamppu. **Rajapinnat:** Virta, Kirkkaus, Väri, Värilämpötila (valitse ne, jotka lampussasi on). Aseta Värilämpötilalle lamppusi tukema alue kelvineinä.

## Mitä voit sanoa {#say}

```say
"Alexa, set [[device]] to green"
"Alexa, set [[device]] to warm white"
"Hey Google, make [[device]] blue"
```

## Työnkulku {#flow}

```flow colour-lights
```

## Tuo se {#import}

1. Valitse **Kopioi työnkulku**, avaa sitten Node-REDissä päävalikko ja valitse **Import**. Liitä työnkulku ja valitse **Import**.
2. Kaksoisnapsauta kutakin **alexa-smart-home-v3**-solmua (ja sen tilasolmua), valitse tilisi ja laitteesi ja valitse sitten **Done**.
3. Kaksoisnapsauta solmua **Send to the bulb** ja valitse MQTT-välittäjäsi. Funktio lähettää Tasmota-topiciin [[topic]], joka on muodostettu laitteesi nimestä. Jos lamppusi käyttää toista topicia, vaihda se funktioon.
4. Valitse **Deploy**. Laitteen solmun alla näkyy **connected**.

## Mitä työnkulkuusi saapuu {#messages}

| Sanot | msg.command | msg.payload |
|---|---|---|
| "set to green" | `SetColor` | `{ "hue": 120, "saturation": 1, "brightness": 1 }` |
| "set to warm white" | `SetColorTemperature` | `2200` (kelviniä) |
| "warmer", "cooler" (vain Alexa) | `DecreaseColorTemperature`, `IncreaseColorTemperature` | sama kuin msg.command |

Alexan nimetyt sävyt: warm white 2200, soft white 2700, white 4000, daylight 5500, cool white 7000.

```tip
Lähetä tilana joko väri tai värilämpötila, älä molempia samassa päivityksessä: toinen korvaa toisen.
```
