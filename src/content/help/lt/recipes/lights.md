---
title: "Šviestuvai: įjungti, išjungti ir ryškumas"
summary: Įjunkite ir išjunkite šviestuvą, nustatykite jo ryškumą ir rodykite jo būseną Alexa ir Google programėlėse.
order: 1
source: 4
related: recipes/colour-lights, state/report-state, devices/types
device: BrightnessController
---

**Įrenginio tipas:** Šviestuvas / lemputė. **Sąsajos:** Maitinimas, Ryškumas. Veikia su Alexa ir Google. Įrenginiui įjunkite **Pranešti būseną**.

## Ką galite pasakyti {#say}

```say
"Alexa, turn on [[device]]"
"Hey Google, set [[device]] to 40 percent"
"Alexa, dim [[device]]"
```

## Srautas {#flow}

Funkcija kiekvieną komandą paverčia pranešimu šviestuvui su Tasmota programine įranga ir siunčia jį per MQTT. Kitokiam šviestuvui pakeiskite funkciją arba pakeiskite ją ir MQTT mazgą jūsų šviestuvo mazgais.

```flow lights
```

## Importuokite {#import}

1. Pasirinkite **Kopijuoti srautą**, tada Node-RED atidarykite pagrindinį meniu ir pasirinkite **Import**. Įklijuokite ir pasirinkite **Import**.
2. Dukart spustelėkite kiekvieną mazgą **alexa-smart-home-v3** (ir jo būsenos mazgą), pasirinkite savo paskyrą ir įrenginį, tada pasirinkite **Done**.
3. Dukart spustelėkite **Send to the light** ir pasirinkite savo MQTT tarpininką. Funkcija siunčia į Tasmota temą [[topic]], sudarytą iš jūsų įrenginio pavadinimo. Jei jūsų šviestuvas naudoja kitą temą, pakeiskite ją funkcijoje.
4. Pasirinkite **Deploy**. Po įrenginio mazgu matysite **connected**.

## Kas atkeliauja į jūsų srautą {#messages}

| Jūs sakote | msg.command | msg.payload |
|---|---|---|
| „turn on“ | `TurnOn` | `"ON"` |
| „turn off“ | `TurnOff` | `"OFF"` |
| „set to 40 percent“ | `SetBrightness` | `40` |
| „brighter“, „dim“ (tik Alexa) | `AdjustBrightness` | `25` arba `-25` |

Kiekviename pranešime taip pat yra `msg.name` (įrenginio pavadinimas) ir `msg.acknowledge`. Žr. [kiekvienos sąsajos pranešimai](/help/reference/messages).

## Šviestuvo būsenos rodymas {#state}

Srautas kiekvieną komandą siunčia ir būsenos mazgui, todėl Alexa ir Google programėlės rodo, ar šviestuvas įjungtas ar išjungtas ir kokį ryškumą nustatėte. Komandoms „brighter“ ir „dim“ būsenos mazgas prideda pakeitimą prie paskutinio savo pranešto ryškumo. Su Node-RED mazgų versija 0.6.0 jis išsaugo tą ryškumą, kai diegiate (Deploy), o paleidus Node-RED naudoja paskutinį paslaugos turimą ryškumą, kai tik gauna įrenginių sąrašą. Kai galite, praneškite tikrąjį šviestuvo ryškumą iš savo srauto (žr. [būsenos pranešimai](/help/state/report-state)).
