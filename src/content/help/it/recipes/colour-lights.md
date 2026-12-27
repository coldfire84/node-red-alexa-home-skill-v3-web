---
title: "Luci colorate: colore e tonalità di bianco"
summary: Imposta un colore o una tonalità di bianco per nome, per le lampadine che lo supportano.
order: 2
source: 1
related: recipes/lights, reference/messages
device: ColorController
---

**Tipo di dispositivo:** Luce/ lampadina. **Interfacce:** Accensione, Luminosità, Colore, Temperatura colore (scegli quelle che ha la tua lampadina). Per Temperatura colore imposta l'intervallo supportato dalla lampadina, in kelvin.

## Cosa puoi dire {#say}

```say
"Alexa, imposta [[device]] su verde"
"Alexa, imposta [[device]] su bianco caldo"
"Hey Google, fai diventare [[device]] blu"
```

## Il flow {#flow}

```flow colour-lights
```

## Importalo {#import}

1. Scegli **Copia flow**, poi in Node-RED apri il menu principale e scegli **Import**. Incolla e scegli **Import**.
2. Fai doppio clic su ogni nodo **alexa-smart-home-v3** (e sul suo nodo di stato), scegli il tuo account e il tuo dispositivo, poi scegli **Done**.
3. Fai doppio clic su **Send to the bulb** e scegli il tuo broker MQTT. La function invia al topic Tasmota [[topic]], ricavato dal nome del tuo dispositivo. Se la tua lampadina usa un altro topic, cambialo nella function.
4. Scegli **Deploy**. Sotto il nodo del dispositivo vedi **connected**.

## Cosa arriva nel tuo flow {#messages}

| Dici | msg.command | msg.payload |
|---|---|---|
| "imposta su verde" | `SetColor` | `{ "hue": 120, "saturation": 1, "brightness": 1 }` |
| "imposta su bianco caldo" | `SetColorTemperature` | `2200` (kelvin) |
| "più calda", "più fredda" (solo Alexa) | `DecreaseColorTemperature`, `IncreaseColorTemperature` | uguale a msg.command |

Le tonalità con nome di Alexa: bianco caldo 2200, bianco tenue 2700, bianco 4000, luce diurna 5500, bianco freddo 7000.

```tip
Invia come stato il colore o la temperatura colore, non entrambi nello stesso aggiornamento: l'uno sostituisce l'altro.
```
