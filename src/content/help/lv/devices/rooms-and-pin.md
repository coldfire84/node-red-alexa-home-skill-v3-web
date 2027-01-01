---
title: Telpas un PIN kodi (Google)
summary: Iesakiet telpu Google Home un pieprasiet PIN, pirms Google atslēdz durvis.
order: 4
source: 2
contexts: device-form
related: devices/types, start/connect-google
---

## Telpas norāde {#room}

**Google telpas norāde** ierīces veidlapā iesaka telpu, piemēram, *Virtuve*, kad Google Home pievieno ierīci. Google Home lietotnē ierīci joprojām varat pārvietot uz citu telpu. Alexa to neizmanto: tā vietā Alexa lietotnē ievietojiet ierīci grupā.

## PIN kodi {#pin}

Ieslēdziet **Google Home divu faktoru aizsardzība** un iestatiet PIN, lai Google to prasītu, pirms izpilda komandu ierīcei. Slēdzenei, ko vadāt ar Google, jābūt PIN.

- Google jautā "What is your security code?", un jūs pasakāt PIN.
- Alexa šo PIN neizmanto. Slēdzeņu balss kodus iestatiet Alexa lietotnē.
- PIN paliek šajā vietnē: tas netiek sūtīts ne uz Google, ne uz Node-RED. Vietne to pārbauda, kad Google pieprasa komandu.
- PIN ir no 4 līdz 8 cipariem. PIN, kas iestatīts pirms šī noteikuma, darbojas, līdz to nomaināt.
- Pēc 5 nepareiziem slēdzenes PIN 15 minūtēs vai 20 jūsu kontā dienā Google aptur komandas, kurām vajag PIN. Manas ierīces rāda, kad tās atkal darbosies. Jauns slēdzenes PIN apturēšanu noņem uzreiz.
