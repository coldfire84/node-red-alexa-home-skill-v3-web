---
title: Mezgls rāda "disconnected"
summary: Kad Node-RED nevar savienoties ar pakalpojumu.
order: 6
source: 1
related: start/install-nodes, troubleshoot/linking-fails
---

Node-RED mezgli savienojas ar pakalpojumu, izmantojot jūsu lietotājvārdu un paroli, pa šifrētu savienojumu.

1. **Verificēts konts?** Mezgli nevar savienoties, kamēr jūsu e-pasta adrese nav verificēta.
2. **Lietotājvārds un parole:** veiciet dubultklikšķi uz mezgla, ar zīmuļa pogu atveriet savu kontu un ievadiet tos vēlreiz. Ja šajā vietnē mainījāt paroli, ievadiet šeit jauno.
3. **Resursdatoru nosaukumi:** **MQTT Hostname** un **Web API Hostname** jāatstāj nemainīti.
4. **Tīkls:** Node-RED jāpiekļūst internetam caur portu 8883 (MQTT pa TLS) un portu 443 (HTTPS). Ja ports 8883 ir bloķēts, mezglu versija 0.4.68 pārslēdzas uz portu 1883 bez šifrēšanas. Lai savienojums paliktu šifrēts, atļaujiet 8883 un bloķējiet 1883.
5. **Pārbaudiet paroli:** pārlūkā atveriet [/api/v1/devices](/api/v1/devices) un pierakstieties ar savu lietotājvārdu un paroli. Jums jāredz teksta lapa par jūsu ierīcēm. Ja saņemat kļūdu, [atiestatiet paroli](/lost-password).

Node-RED žurnāls rāda, ko dara mezgli, arī to versiju. Skatiet [kā lūgt palīdzību](/help/troubleshoot/asking-for-help).
