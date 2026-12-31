---
title: Stāvokļa rādīšana Alexa un Google lietotnēs
summary: Ļaujiet lietotnēm rādīt, vai gaisma ir ieslēgta, un sensoriem palaist Alexa rutīnas.
order: 1
source: 2
contexts: report-state
related: state/acknowledge, reference/state-messages, troubleshoot/wrong-state
---

Stāvokļa ziņošana ļauj Alexa un Google Home lietotnēm rādīt jūsu ierīču stāvokli, piemēram, vai gaisma ir ieslēgta vai cik silti ir telpā, un ļauj Alexa rutīnām sākties no sensoriem. Tā nav obligāta: balss komandas darbojas arī bez tās.

## Ieslēdziet Ziņot stāvokli {#turn-on}

1. Lapā **Manas ierīces** pie ierīces izvēlieties **Rediģēt**.
2. Sadaļā **Stāvokļa ziņošana** ieslēdziet **Ziņot stāvokli** un izvēlieties **Saglabāt**.

```warning
Izslēdziet Ziņot stāvokli katrai ierīcei, kuras stāvokli nesūtāt. Citādi Alexa prasa stāvokli, kas nekad nemainās, un var rādīt, ka ierīce neatbild.
```

## Stāvokļa sūtīšana no plūsmas {#send}

Pievienojiet ierīcei mezglu **alexa-smart-home-v3-state** un sūtiet tam ziņojumus. Ir divi veidi, un lielākā daļa plūsmu izmanto abus:

1. **Pēc komandas:** savienojiet mezglu **alexa-smart-home-v3** tieši ar stāvokļa mezglu. Stāvokļa mezgls pats pārvērš komandu par stāvokli, piemēram, `TurnOn` par `power: "ON"`.
2. **Kad ierīce mainās pati** (tās poga, taimeris, cita lietotne): sūtiet jauno stāvokli no sava function mezgla. Tas ir ārpusjoslas (out-of-band) atjauninājums. Tam nav `msg.command`, tāpēc tam nav vajadzīgs `msg.acknowledge`:

```js
return { payload: { state: { power: msg.payload } } };
```

[Kontaktdakšas recepte](/help/recipes/plugs) parāda abus. Katrai ierīcei izmantojiet vienu stāvokļa mezglu, tai pašai ierīcei, kas tās komandu mezglam.

## Ko stāvokļa mezgls dara ar komandām {#limits}

- Relatīvas izmaiņas ("brighter", "warmer", "raise the temperature") tiek pieskaitītas pēdējam stāvoklim, ko mezgls ziņoja, un paliek diapazonā. Komandām "warmer" un "cooler" tas pieņem 500 kelvinu izmaiņu: ja jūsu plūsma maina gaismu par citu lielumu, ziņojiet patieso vērtību.
- Pēc Node-RED startēšanas vai tad, kad izvietošana restartē mezglus, mezgls vēl nezina pašreizējo vērtību. Līdz tam tas neko neziņo par spilgtumu un krāsu temperatūru, bet procentiem, diapazonam, skaļumam un mērķa temperatūrai sūta izmaiņu. Vienreiz nosūtiet ierīces stāvokli, lai to iestatītu.
- Google sūta ventilatoru ātrumus kā `"S1"` līdz `"S10"`. Stāvokļa mezgls tos ziņo kā `rangeValue` no 1 līdz 10. Stāvoklī, ko veido jūsu plūsma, izmantojiet skaitli.
- Ainām, kanālu maiņai un atskaņošanai nav stāvokļa. Stāvokļa mezgls tās ignorē.
- Google termostata režīms `ON` nav stāvoklis, ko mezgls pieņem: skatiet [termostati](/help/recipes/thermostats#on).
- Nekopējiet `msg.command` savos stāvokļa ziņojumos.

## Kad lietotnes atjauninās {#when}

Gaismas, kontaktdakšas, slēdzenes, termostati, ventilatori, žalūzijas un (tikai Alexa) kontakta un kustības sensori Alexa un Google tiek atjaunināti uzreiz. Citu veidu ierīces rāda saglabāto stāvokli, kad lietotne to prasa, piemēram, kad atverat ierīci.

Pirmais ierīces atjauninājums tiek nosūtīts uzreiz. Atjauninājumi nākamajā pussekundē tiek apvienoti un nosūtīti kopā: vēlāka vērtība aizstāj agrāku, un izmaiņas (nosaukumi, kas beidzas ar Delta) tiek saskaitītas. Pēdējā jūsu plūsmas nosūtītā stāvokļa atkārtojums tiek atmests, izņemot izmaiņas. Pakalpojums atmet arī atjauninājumu, kas atbilst stāvoklim, kas tam jau ir.

Ne katrai saskarnei ir stāvoklis: skatiet [stāvokļa ziņojumi](/help/reference/state-messages).
