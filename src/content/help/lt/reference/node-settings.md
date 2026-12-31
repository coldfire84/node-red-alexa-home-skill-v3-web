---
title: Mazgų nustatymai
summary: Paskyros, komandų, būsenos ir atsakymo mazgų nustatymai.
order: 3
source: 2
related: start/install-nodes, state/acknowledge
---

Paketas `node-red-contrib-alexa-smart-home` prideda keturis mazgus. Šiame puslapyje aprašyta versija 0.5.0, kuriai reikia Node-RED 4.1 ar naujesnės ir Node.js 22.9 ar naujesnės versijos. Kiekvieno mazgo redagavimo lango apačioje rodoma versija.

| Mazgas | Ką jis daro | Nustatymai |
|---|---|---|
| Paskyra (konfigūracijos mazgas) | Prisijungia prie paslaugos | Username, Password, MQTT Hostname ir Web API Hostname (palikite tokius, kokie yra) |
| alexa-smart-home-v3 | Kiekvieną įrenginio komandą siunčia į jūsų srautą | Account, Device, Auto Acknowledge, Topic (nukopijuojama į `msg.topic`) |
| alexa-smart-home-v3-state | Praneša įrenginio būseną | Account, Device |
| alexa-smart-home-v3-resp | Atsako į komandą, kai Auto Acknowledge išjungtas | nėra |

- Paskyrą pridėkite vieną kartą ir naudokite ją visuose srautuose.
- Paskyros nustatymuose **Check account** patikrina naudotojo vardą ir slaptažodį prieš jums diegiant. Jis parodo, kiek įrenginių turi paskyra, arba kodėl nepavyko prisijungti.
- Kiekvienam įrenginiui naudokite vieną komandų mazgą ir vieną būsenos mazgą.
- Sąrašas **Device** įkeliamas, kai pasirenkate paskyrą. Pridėję įrenginį šioje svetainėje, spustelėkite atnaujinimo mygtuką šalia sąrašo, kad jį pamatytumėte.
- Po kiekvienu mazgu rodoma **connected** arba **disconnected**.

Versijoje 0.5.0 nėra nustatymo Context Store ir nėra nustatymo siųsti būseną tik išvardytiems įrenginiams. Mazgai paskutinę kiekvieno įrenginio būseną laiko atmintyje ir siunčia būseną tik jūsų paskyroje esantiems įrenginiams. Senesnėmis versijomis sukurti srautai ir toliau veikia.
