---
title: Būsenos rodymas Alexa ir Google programėlėse
summary: Leiskite programėlėms rodyti, ar šviestuvas įjungtas, o jutikliams – paleisti Alexa rutinas.
order: 1
source: 2
contexts: report-state
related: state/acknowledge, reference/state-messages, troubleshoot/wrong-state
---

Būsenos pranešimai leidžia Alexa ir Google Home programėlėms rodyti jūsų įrenginių būseną, pavyzdžiui, ar šviestuvas įjungtas ar kokia šilta kambaryje, o Alexa rutinoms – pasileisti nuo jutiklių. Tai neprivaloma: balso komandos veikia ir be to.

## Įjunkite Pranešti būseną {#turn-on}

1. Puslapyje **Mano įrenginiai** prie įrenginio pasirinkite **Redaguoti**.
2. Skiltyje **Būsenos pranešimai** įjunkite **Pranešti būseną** ir pasirinkite **Išsaugoti**.

```warning
Išjunkite Pranešti būseną kiekvienam įrenginiui, kurio būsenos nesiunčiate. Kitaip Alexa klausia būsenos, kuri niekada nesikeičia, ir gali rodyti, kad įrenginys neatsako.
```

## Būsenos siuntimas iš srauto {#send}

Pridėkite įrenginiui mazgą **alexa-smart-home-v3-state** ir siųskite jam pranešimus. Yra du būdai, ir dauguma srautų naudoja abu:

1. **Po komandos:** mazgą **alexa-smart-home-v3** sujunkite tiesiai su būsenos mazgu. Būsenos mazgas pats paverčia komandą būsena, pavyzdžiui, `TurnOn` – į `power: "ON"`.
2. **Kai įrenginys pasikeičia pats** (jo mygtukas, laikmatis, kita programėlė): naują būseną siųskite iš savo function mazgo. Tai atnaujinimas ne per komandą (out-of-band). Jame nėra `msg.command`, todėl jam nereikia `msg.acknowledge`:

```js
return { payload: { state: { power: msg.payload } } };
```

[Kištuko receptas](/help/recipes/plugs) rodo abu būdus. Kiekvienam įrenginiui naudokite vieną būsenos mazgą, tam pačiam įrenginiui kaip ir jo komandų mazgas.

## Ką būsenos mazgas daro su komandomis {#limits}

- Santykiniai pakeitimai („brighter“, „warmer“, „raise the temperature“) pridedami prie paskutinės mazgo praneštos būsenos ir išlaikomi diapazone. Komandoms „warmer“ ir „cooler“ mazgas laiko, kad pokytis yra 500 kelvinų: jei jūsų srautas šviestuvą pakeičia kitu dydžiu, praneškite tikrąją reikšmę.
- Paleidus Node-RED arba diegimui iš naujo paleidus mazgus, mazgas dar nežino dabartinės reikšmės. Iki tol ryškumui ir spalvos temperatūrai jis nieko nepraneša, o procentams, diapazonui, garsumui ir tikslinei temperatūrai siunčia pokytį. Vieną kartą nusiųskite įrenginio būseną, kad ją nustatytumėte.
- Google ventiliatorių greičius siunčia kaip nuo `"S1"` iki `"S10"`. Būsenos mazgas juos praneša kaip `rangeValue` nuo 1 iki 10. Būsenoje, kurią sudaro jūsų srautas, naudokite skaičių.
- Scenos, kanalų keitimas ir atkūrimas neturi būsenos. Būsenos mazgas jų nepaiso.
- Google termostato režimas `ON` nėra būsena, kurią mazgas priima: žr. [termostatai](/help/recipes/thermostats#on).
- Nekopijuokite `msg.command` į savo būsenos pranešimus.

## Kada atsinaujina programėlės {#when}

Šviestuvai, kištukai, užraktai, termostatai, ventiliatoriai, žaliuzės ir (tik Alexa) kontaktiniai bei judesio jutikliai Alexa ir Google atnaujinami iškart. Kitų tipų įrenginiai rodo išsaugotą būseną, kai programėlė jos paprašo, pavyzdžiui, kai atidarote įrenginį.

Pirmasis įrenginio atnaujinimas siunčiamas iškart. Per kitą pusę sekundės gauti atnaujinimai sujungiami ir siunčiami kartu: vėlesnė reikšmė pakeičia ankstesnę, o pokyčiai (pavadinimai, kurie baigiasi Delta) sudedami. Paskutinės jūsų srauto išsiųstos būsenos pakartojimas atmetamas, išskyrus pokyčius. Paslauga taip pat atmeta atnaujinimą, kuris sutampa su jau turima būsena.

Ne kiekviena sąsaja turi būseną: žr. [būsenos pranešimai](/help/reference/state-messages).
