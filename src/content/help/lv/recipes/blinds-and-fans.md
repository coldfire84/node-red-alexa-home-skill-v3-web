---
title: "Žalūzijas un ventilatori"
summary: Atveriet, aizveriet un novietojiet žalūzijas; iestatiet ventilatora ātrumu.
order: 5
source: 2
related: devices/types, reference/messages
---

**Ierīces veids:** Iekšējās žalūzijas vai Ārējās žalūzijas, vai Ventilators. **Saskarne:** Diapazons (ventilatoram arī Barošana). Darbojas ar Alexa un Google.

Žalūzijām 0 nozīmē aizvērts, 100 – atvērts. Ventilatoriem un citām ierīcēm diapazons ir no 0 līdz 10: zems ir 1, vidējs 5 un augsts 10.

## Ko varat teikt {#say}

```say
"Alexa, open [[device|Lounge Blind]]"
"Alexa, set [[device|Lounge Blind]] to 50"
"Hey Google, close [[device|Lounge Blind]]"
```

## Plūsma {#flow}

Šī plūsma ir paredzēta žalūzijām ar Tasmota žalūziju vadību. Tā atceras pozīciju, tāpēc darbojas "raise" un "lower", un ziņo jauno pozīciju kā stāvokli.

```flow blinds
```

## Importējiet {#import}

1. Izvēlieties **Kopēt plūsmu**, pēc tam Node-RED atveriet galveno izvēlni un izvēlieties **Import**. Ielīmējiet un izvēlieties **Import**.
2. Veiciet dubultklikšķi uz katra mezgla **alexa-smart-home-v3** (un tā stāvokļa mezgla), izvēlieties savu kontu un ierīci, pēc tam izvēlieties **Done**.
3. Mezglā **Send to the blind** izvēlieties savu MQTT brokeri. Funkcija sūta uz Tasmota tēmu [[topic]], kas veidota no jūsu ierīces nosaukuma. Ja jūsu žalūzijas izmanto citu tēmu, nomainiet to funkcijā.
4. Izvēlieties **Deploy**. Zem ierīces mezgla redzams **connected**.

## Kas nonāk jūsu plūsmā {#messages}

| Jūs sakāt | msg.command | msg.payload |
|---|---|---|
| "open", "close", "set to 50" | `SetRangeValue` | `100`, `0`, `50` |
| "raise", "lower" (tikai Alexa) | `AdjustRangeValue` | `10` vai `-10` |

## Ventilatori {#fans}

Ar Google ventilatora ātrums pienāk kā teksts no `"S1"` līdz `"S10"`. Ja tas ir savienots tieši ar stāvokļa mezglu, tas tiek ziņots kā `rangeValue` no 1 līdz 10. Stāvoklī, ko veido jūsu plūsma, vispirms pārvērtiet to par skaitli. Ja ventilatoram ir saskarne Barošana, izslēgtu ventilatoru ziņojiet ar `power`, nevis ar ātrumu 0.
