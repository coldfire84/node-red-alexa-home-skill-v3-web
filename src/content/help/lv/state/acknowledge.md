---
title: Komandu apstiprināšana
summary: Paziņojiet Alexa un Google, vai komanda izdevās, nevis pieņemiet, ka izdevās.
order: 2
source: 2
related: state/report-state, reference/node-settings
---

Katram mezglam **alexa-smart-home-v3**, kad to pievienojat, **Auto Acknowledge** ir ieslēgts. Tad mezgls uzreiz paziņo Alexa vai Google, ka komanda izdevās. Tas ir pareizi gandrīz katrai plūsmai.

## Vispirms pārbaudīt {#manual}

Ja vēlaties pārbaudīt, vai ierīce tiešām izdarīja to, kas tai lūgts (piemēram, garāžas vārti), izslēdziet **Auto Acknowledge** un atbildiet paši:

1. Izlaidiet ziņojumu no mezgla **alexa-smart-home-v3** caur saviem mezgliem. Saglabājiet sākotnējo ziņojumu: tā slēptie lauki (`msg._messageId`, `msg._endpointId`, `msg._confId`) identificē komandu.
2. Iestatiet `msg.acknowledge` uz `true`, ja izdevās, vai `false`, ja ne.
3. Nosūtiet to mezglam **alexa-smart-home-v3-resp**.

```warning
Atbildiet 1 sekundes laikā pēc komandas. Alexa pārtrauc gaidīt pēc aptuveni 1,5 sekundēm un Google pēc 2 sekundēm, un tad saka, ka ierīce neatbild. Atbildes mezgls, kas saņem novēlotu atbildi, Node-RED rāda brīdinājumu.
```

Kad Auto Acknowledge ir izslēgts, ziņojumi pienāk ar `msg.acknowledge` vērtību `false`. Iestatiet to uz `true` arī pirms tie sasniedz stāvokļa mezglu, citādi to stāvoklis netiek ziņots.
