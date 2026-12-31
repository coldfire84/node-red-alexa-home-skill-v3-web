---
title: Mezglu iestatījumi
summary: Konta, komandu, stāvokļa un atbildes mezglu iestatījumi.
order: 3
source: 2
related: start/install-nodes, state/acknowledge
---

Pakotne `node-red-contrib-alexa-smart-home` pievieno četrus mezglus. Šajā lapā aprakstīta versija 0.5.0, kurai vajadzīgs Node-RED 4.1 vai jaunāks un Node.js 22.9 vai jaunāks. Katra mezgla rediģēšanas loga apakšā redzama versija.

| Mezgls | Ko tas dara | Iestatījumi |
|---|---|---|
| Konts (konfigurācijas mezgls) | Pierakstās pakalpojumā | Username, Password, MQTT Hostname un Web API Hostname (atstājiet nemainītus) |
| alexa-smart-home-v3 | Sūta katru ierīces komandu jūsu plūsmā | Account, Device, Auto Acknowledge, Topic (tiek nokopēts uz `msg.topic`) |
| alexa-smart-home-v3-state | Ziņo ierīces stāvokli | Account, Device |
| alexa-smart-home-v3-resp | Atbild uz komandu, kad Auto Acknowledge ir izslēgts | nav |

- Pievienojiet kontu vienreiz un izmantojiet to visās plūsmās.
- Konta iestatījumos **Check account** pārbauda lietotājvārdu un paroli, pirms izvietojat. Tas parāda, cik ierīču ir kontā, vai kāpēc pierakstīšanās neizdevās.
- Katrai ierīcei izmantojiet vienu komandu mezglu un vienu stāvokļa mezglu.
- Saraksts **Device** ielādējas, kad izvēlaties kontu. Pēc ierīces pievienošanas šajā vietnē izmantojiet atsvaidzināšanas pogu blakus sarakstam, lai to redzētu.
- Zem katra mezgla redzams **connected** vai **disconnected**.

Versijā 0.5.0 nav iestatījuma Context Store un nav iestatījuma, lai sūtītu stāvokli tikai uzskaitītām ierīcēm. Mezgli glabā katras ierīces pēdējo stāvokli atmiņā un sūta stāvokli tikai ierīcēm, kas ir jūsu kontā. Plūsmas, kas izveidotas ar vecākām versijām, turpina darboties.
