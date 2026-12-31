---
title: "Žaliuzės ir ventiliatoriai"
summary: Atidarykite, uždarykite ir nustatykite žaliuzių padėtį; nustatykite ventiliatoriaus greitį.
order: 5
source: 2
related: devices/types, reference/messages
---

**Įrenginio tipas:** Vidaus žaliuzės arba Lauko žaliuzės, arba Ventiliatorius. **Sąsaja:** Diapazonas (ventiliatoriui ir Maitinimas). Veikia su Alexa ir Google.

Žaliuzėms 0 reiškia uždaryta, 100 – atidaryta. Ventiliatoriams ir kitiems įrenginiams diapazonas yra nuo 0 iki 10: mažas – 1, vidutinis – 5, didelis – 10.

## Ką galite pasakyti {#say}

```say
"Alexa, open [[device|Lounge Blind]]"
"Alexa, set [[device|Lounge Blind]] to 50"
"Hey Google, close [[device|Lounge Blind]]"
```

## Srautas {#flow}

Šis srautas skirtas žaliuzėms su Tasmota žaliuzių valdikliu. Jis įsimena padėtį, todėl veikia „raise“ ir „lower“, ir praneša naują padėtį kaip būseną.

```flow blinds
```

## Importuokite {#import}

1. Pasirinkite **Kopijuoti srautą**, tada Node-RED atidarykite pagrindinį meniu ir pasirinkite **Import**. Įklijuokite ir pasirinkite **Import**.
2. Dukart spustelėkite kiekvieną mazgą **alexa-smart-home-v3** (ir jo būsenos mazgą), pasirinkite savo paskyrą ir įrenginį, tada pasirinkite **Done**.
3. Mazge **Send to the blind** pasirinkite savo MQTT tarpininką. Funkcija siunčia į Tasmota temą [[topic]], sudarytą iš jūsų įrenginio pavadinimo. Jei jūsų žaliuzės naudoja kitą temą, pakeiskite ją funkcijoje.
4. Pasirinkite **Deploy**. Po įrenginio mazgu matysite **connected**.

## Kas atkeliauja į jūsų srautą {#messages}

| Jūs sakote | msg.command | msg.payload |
|---|---|---|
| „open“, „close“, „set to 50“ | `SetRangeValue` | `100`, `0`, `50` |
| „raise“, „lower“ (tik Alexa) | `AdjustRangeValue` | `10` arba `-10` |

## Ventiliatoriai {#fans}

Su Google ventiliatoriaus greitis atkeliauja kaip tekstas nuo `"S1"` iki `"S10"`. Prijungtas tiesiai prie būsenos mazgo, jis pranešamas kaip `rangeValue` nuo 1 iki 10. Būsenoje, kurią sudaro jūsų srautas, pirmiausia paverskite jį skaičiumi. Jei ventiliatorius turi sąsają Maitinimas, išjungtą ventiliatorių praneškite per `power`, o ne greičiu 0.
