---
title: Jūs esat sasniedzis ierobežojumu
summary: Ierobežojumi kontam un ierīcei un kad tie tiek atiestatīti.
order: 5
source: 3
contexts: limits
related: troubleshoot/not-responding, devices/change-and-delete
---

Ierobežojumi aizsargā pakalpojumu un uztur to ātru un uzticamu visiem. Ikdienas lietošanā maz ticams, ka tos sasniegsiet. Jūs varat tos sasniegt testēšanas laikā.

| Kas | Ierobežojums |
|---|---|
| Ierīces vienā kontā | 300, tas ir maksimums, ko atļauj Alexa |
| Alexa stāvokļa pieprasījumi (piemēram, ierīce atvērta Alexa lietotnē) | 250 vienai ierīcei stundā |
| Google pieprasījumi (komandas un stāvoklis) | 1000 vienam kontam stundā |
| Alexa prasmes sasaiste | 20 vienam kontam stundā |

Komandas netiek ieskaitītas Alexa stāvokļa ierobežojumā. Pierakstīšanās, reģistrācijas un citām lapām arī ir ierobežojumi vienai adresei, lai aizsargātu pret ļaunprātīgu izmantošanu.

## Kad sasniedzat ierobežojumu {#reached}

- **Alexa stāvokļa pieprasījumi:** Alexa lietotne nevar rādīt šīs ierīces stāvokli, līdz stunda beigusies. Node-RED atkļūdošanas sānjoslā redzams brīdinājums. Neatstājiet Alexa lietotni ilgi atvērtu pie ierīces.
- **Google pieprasījumi:** Google pieprasījumi tiek noraidīti, līdz stunda beigusies.
- **Sasaiste:** pirms sasaistāt atkārtoti, pagaidiet stundu.

Ierobežojumi var mainīties bez brīdinājuma.
