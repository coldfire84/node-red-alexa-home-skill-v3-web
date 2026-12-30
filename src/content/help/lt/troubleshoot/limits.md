---
title: Pasiekėte apribojimą
summary: Paskyros ir įrenginio apribojimai ir kada jie atsinaujina.
order: 5
source: 3
contexts: limits
related: troubleshoot/not-responding, devices/change-and-delete
---

Apribojimai saugo paslaugą ir padeda ją išlaikyti greitą bei patikimą visiems. Kasdien naudojantis jų pasiekti beveik neįmanoma. Juos galite pasiekti testuodami.

| Kas | Apribojimas |
|---|---|
| Įrenginių vienoje paskyroje | 300, tai daugiausia, kiek leidžia Alexa |
| Alexa būsenos užklausos (pavyzdžiui, įrenginys atidarytas Alexa programėlėje) | 250 vienam įrenginiui per valandą |
| Google užklausos (komandos ir būsena) | 1 000 vienai paskyrai per valandą |
| Alexa įgūdžio susiejimas | 20 vienai paskyrai per valandą |

Komandos neįskaičiuojamos į Alexa būsenos apribojimą. Prisijungimas, registracija ir kiti puslapiai taip pat turi apribojimus vienam adresui, kad būtų apsaugota nuo piktnaudžiavimo.

## Kai pasiekiate apribojimą {#reached}

- **Alexa būsenos užklausos:** Alexa programėlė negali rodyti to įrenginio būsenos, kol nepraeis valanda. Node-RED derinimo šoninėje juostoje rodomas įspėjimas. Nepalikite Alexa programėlės ilgam atidarytos ties įrenginiu.
- **Google užklausos:** Google užklausos atmetamos, kol nepraeis valanda.
- **Susiejimas:** prieš susiedami iš naujo, palaukite valandą.

Apribojimai gali keistis be įspėjimo.
