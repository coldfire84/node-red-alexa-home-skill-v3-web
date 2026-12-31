---
title: Mezgls rāda "disconnected"
summary: Kad Node-RED nevar savienoties ar pakalpojumu.
order: 6
source: 3
related: start/install-nodes, troubleshoot/linking-fails
---

Node-RED mezgli savienojas ar pakalpojumu, izmantojot jūsu lietotājvārdu un paroli, pa šifrētu savienojumu.

1. **Verificēts konts?** Mezgli nevar savienoties, kamēr jūsu e-pasta adrese nav verificēta.
2. **Lietotājvārds un parole:** veiciet dubultklikšķi uz mezgla, ar zīmuļa pogu atveriet savu kontu un izvēlieties **Check account**. Tas pasaka, vai lietotājvārds un parole darbojas un cik ierīču ir kontā. Ja šajā vietnē mainījāt paroli, ievadiet šeit jauno.
3. **Resursdatoru nosaukumi:** **MQTT Hostname** un **Web API Hostname** jāatstāj nemainīti.
4. **Tīkls:** Node-RED jāpiekļūst internetam caur portu 8883 (MQTT pa TLS) un portu 443 (HTTPS). Mezglu versija 0.5.0 izmanto tikai portu 8883 un pārbauda servera sertifikātu. Ja ports 8883 ir bloķēts, mezgli nevar savienoties. Vecākās versijas pārslēdzās uz portu 1883 bez šifrēšanas, bet 0.5.0 to nekad nedara.
5. **Versijas:** mezglu versijai 0.5.0 vajadzīgs Node-RED 4.1 vai jaunāks un Node.js 22.9 vai jaunāks. Ja jums ir vecākas versijas, palieciet pie mezglu versijas 0.4.
6. **Pārbaudiet paroli:** pārlūkā atveriet [/api/v1/devices](/api/v1/devices) un pierakstieties ar savu lietotājvārdu un paroli. Jums jāredz teksta lapa par jūsu ierīcēm. Ja saņemat kļūdu, [atiestatiet paroli](/lost-password).

Ja pakalpojums atsaka savienojumu, mezgls zem sevis rāda iemeslu, piemēram, "refused: not authorized". Node-RED žurnāls rāda, ko dara mezgli, arī to versiju, kad tie savienojas. Skatiet [kā lūgt palīdzību](/help/troubleshoot/asking-for-help).
