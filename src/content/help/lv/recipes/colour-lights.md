---
title: "Krāsainas gaismas: krāsa un baltās krāsas toņi"
summary: Iestatiet krāsu vai baltās krāsas toni pēc nosaukuma spuldzēm, kas to atbalsta.
order: 2
source: 1
related: recipes/lights, reference/messages
device: ColorController
---

**Ierīces veids:** Gaisma/ spuldze. **Saskarnes:** Barošana, Spilgtums, Krāsa, Krāsu temperatūra (izvēlieties tās, kas ir jūsu spuldzei). Krāsu temperatūrai iestatiet spuldzes atbalstīto diapazonu kelvinos.

## Ko varat teikt {#say}

```say
"Alexa, set [[device]] to green"
"Alexa, set [[device]] to warm white"
"Hey Google, make [[device]] blue"
```

## Plūsma {#flow}

```flow colour-lights
```

## Importējiet {#import}

1. Izvēlieties **Kopēt plūsmu**, pēc tam Node-RED atveriet galveno izvēlni un izvēlieties **Import**. Ielīmējiet un izvēlieties **Import**.
2. Veiciet dubultklikšķi uz katra mezgla **alexa-smart-home-v3** (un tā stāvokļa mezgla), izvēlieties savu kontu un ierīci, pēc tam izvēlieties **Done**.
3. Veiciet dubultklikšķi uz **Send to the bulb** un izvēlieties savu MQTT brokeri. Funkcija sūta uz Tasmota tēmu [[topic]], kas veidota no jūsu ierīces nosaukuma. Ja jūsu spuldze izmanto citu tēmu, nomainiet to funkcijā.
4. Izvēlieties **Deploy**. Zem ierīces mezgla redzams **connected**.

## Kas nonāk jūsu plūsmā {#messages}

| Jūs sakāt | msg.command | msg.payload |
|---|---|---|
| "set to green" | `SetColor` | `{ "hue": 120, "saturation": 1, "brightness": 1 }` |
| "set to warm white" | `SetColorTemperature` | `2200` (kelvini) |
| "warmer", "cooler" (tikai Alexa) | `DecreaseColorTemperature`, `IncreaseColorTemperature` | tas pats, kas msg.command |

Alexa nosauktie toņi: warm white 2200, soft white 2700, white 4000, daylight 5500, cool white 7000.

```tip
Kā stāvokli sūtiet krāsu vai krāsu temperatūru, nevis abas vienā atjauninājumā: viena aizstāj otru.
```
