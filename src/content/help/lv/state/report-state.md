---
title: Stāvokļa rādīšana Alexa un Google lietotnēs
summary: Ļaujiet lietotnēm rādīt, vai gaisma ir ieslēgta, un sensoriem palaist Alexa rutīnas.
order: 1
source: 1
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
2. **Kad ierīce mainās pati** (tās poga, taimeris, cita lietotne): sūtiet jauno stāvokli no sava function mezgla. Tas ir ārpusjoslas (out-of-band) atjauninājums:

```js
return { payload: { state: { power: msg.payload } }, acknowledge: true };
```

[Kontaktdakšas recepte](/help/recipes/plugs) parāda abus. Katrai ierīcei izmantojiet vienu stāvokļa mezglu, tai pašai ierīcei, kas tās komandu mezglam.

## Ko stāvokļa mezgls nevar pārvērst {#limits}

- Relatīvas izmaiņas ("brighter", "warmer", "raise the temperature") netiek pārvērstas par stāvokli: aprēķiniet jauno vērtību savā plūsmā un nosūtiet to.
- Ainām, kanālu maiņai un atskaņošanai nav stāvokļa: nesavienojiet tās ar stāvokļa mezglu.
- Google sūta ventilatoru ātrumus kā `"S1"` līdz `"S10"`: vispirms pārvērtiet tos par skaitļiem.
- Nekopējiet `msg.command` savos stāvokļa ziņojumos.

## Kad lietotnes atjauninās {#when}

Gaismas, kontaktdakšas, slēdzenes, termostati, ventilatori, žalūzijas un (tikai Alexa) kontakta un kustības sensori Alexa un Google tiek atjaunināti uzreiz. Citu veidu ierīces rāda saglabāto stāvokli, kad lietotne to prasa, piemēram, kad atverat ierīci. Atjauninājums, kas ir identisks iepriekšējam, tiek atmests, un atjauninājumi, kas nosūtīti aptuveni sekundes laikā viens pēc otra, var tikt apvienoti.

Ne katrai saskarnei ir stāvoklis: skatiet [stāvokļa ziņojumi](/help/reference/state-messages).
