---
title: Mazgų nustatymai
summary: Paskyros, komandų, būsenos ir atsakymo mazgų nustatymai.
order: 3
source: 1
related: start/install-nodes, state/acknowledge
---

Paketas `node-red-contrib-alexa-smart-home` prideda keturis mazgus. Šiame puslapyje aprašyta versija 0.4.68.

| Mazgas | Ką jis daro | Nustatymai |
|---|---|---|
| Paskyra (konfigūracijos mazgas) | Prisijungia prie paslaugos | Username, Password, MQTT Hostname ir Web API Hostname (palikite tokius, kokie yra), Context Store (atmintyje laikoma saugykla) |
| alexa-smart-home-v3 | Kiekvieną įrenginio komandą siunčia į jūsų srautą | Account, Device, Auto Acknowledge |
| alexa-smart-home-v3-state | Praneša įrenginio būseną | Account, Device |
| alexa-smart-home-v3-resp | Atsako į komandą, kai Auto Acknowledge išjungtas | nėra |

- Paskyrą pridėkite vieną kartą ir naudokite ją visuose srautuose.
- Kiekvienam įrenginiui naudokite vieną komandų mazgą ir vieną būsenos mazgą.
- Pridėję įrenginį šioje svetainėje, spustelėkite atnaujinimo mygtuką šalia sąrašo **Device**, kad jį pamatytumėte.
- Po kiekvienu mazgu rodoma **connected** arba **disconnected**.
