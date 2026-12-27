---
title: Mezglu iestatījumi
summary: Konta, komandu, stāvokļa un atbildes mezglu iestatījumi.
order: 3
source: 1
related: start/install-nodes, state/acknowledge
---

Pakotne `node-red-contrib-alexa-smart-home` pievieno četrus mezglus. Šajā lapā aprakstīta versija 0.4.68.

| Mezgls | Ko tas dara | Iestatījumi |
|---|---|---|
| Konts (konfigurācijas mezgls) | Pierakstās pakalpojumā | Username, Password, MQTT Hostname un Web API Hostname (atstājiet nemainītus), Context Store (atmiņā glabāta krātuve) |
| alexa-smart-home-v3 | Sūta katru ierīces komandu jūsu plūsmā | Account, Device, Auto Acknowledge |
| alexa-smart-home-v3-state | Ziņo ierīces stāvokli | Account, Device |
| alexa-smart-home-v3-resp | Atbild uz komandu, kad Auto Acknowledge ir izslēgts | nav |

- Pievienojiet kontu vienreiz un izmantojiet to visās plūsmās.
- Katrai ierīcei izmantojiet vienu komandu mezglu un vienu stāvokļa mezglu.
- Pēc ierīces pievienošanas šajā vietnē izmantojiet atsvaidzināšanas pogu blakus sarakstam **Device**, lai to redzētu.
- Zem katra mezgla redzams **connected** vai **disconnected**.
