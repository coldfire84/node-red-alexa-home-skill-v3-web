---
title: "Spalvoti šviestuvai: spalva ir baltos atspalviai"
summary: Nustatykite spalvą ar baltos atspalvį pagal pavadinimą lemputėms, kurios tai palaiko.
order: 2
source: 1
related: recipes/lights, reference/messages
device: ColorController
---

**Įrenginio tipas:** Šviestuvas / lemputė. **Sąsajos:** Maitinimas, Ryškumas, Spalva, Spalvos temperatūra (pasirinkite tas, kurias turi jūsų lemputė). Spalvos temperatūrai nustatykite jūsų lemputės palaikomą diapazoną kelvinais.

## Ką galite pasakyti {#say}

```say
"Alexa, set [[device]] to green"
"Alexa, set [[device]] to warm white"
"Hey Google, make [[device]] blue"
```

## Srautas {#flow}

```flow colour-lights
```

## Importuokite {#import}

1. Pasirinkite **Kopijuoti srautą**, tada Node-RED atidarykite pagrindinį meniu ir pasirinkite **Import**. Įklijuokite ir pasirinkite **Import**.
2. Dukart spustelėkite kiekvieną mazgą **alexa-smart-home-v3** (ir jo būsenos mazgą), pasirinkite savo paskyrą ir įrenginį, tada pasirinkite **Done**.
3. Dukart spustelėkite **Send to the bulb** ir pasirinkite savo MQTT tarpininką. Funkcija siunčia į Tasmota temą [[topic]], sudarytą iš jūsų įrenginio pavadinimo. Jei jūsų lemputė naudoja kitą temą, pakeiskite ją funkcijoje.
4. Pasirinkite **Deploy**. Po įrenginio mazgu matysite **connected**.

## Kas atkeliauja į jūsų srautą {#messages}

| Jūs sakote | msg.command | msg.payload |
|---|---|---|
| „set to green“ | `SetColor` | `{ "hue": 120, "saturation": 1, "brightness": 1 }` |
| „set to warm white“ | `SetColorTemperature` | `2200` (kelvinai) |
| „warmer“, „cooler“ (tik Alexa) | `DecreaseColorTemperature`, `IncreaseColorTemperature` | tas pats kaip msg.command |

Alexa įvardyti atspalviai: warm white 2200, soft white 2700, white 4000, daylight 5500, cool white 7000.

```tip
Kaip būseną siųskite spalvą arba spalvos temperatūrą, ne abi viename atnaujinime: viena pakeičia kitą.
```
