---
title: "Jāpārskata": ko tas nozīmē un kā to novērst
summary: Ierīces, kas saglabātas pirms pašreizējām pārbaudēm, var būt jāmaina. Šajā lapā ir katra problēma un tās risinājums.
order: 3
source: 1
contexts: needs-review-chip
related: devices/naming, troubleshoot/missing-device
---

Atzīme **Jāpārskata** blakus ierīcei lapā **Manas ierīces** nozīmē, ka ierīce tika saglabāta, pirms vietne sāka pārbaudīt ierīces tā, kā tagad. Lielākā daļa šādu ierīču turpina darboties. Dažas problēmas neļauj ierīcei nonākt Alexa, kamēr tās nenovēršat.

Izvēlieties atzīmi, lai atvērtu ierīces veidlapu pie tās problēmu saraksta. Varat saglabāt citas izmaiņas un novērst problēmas, kad būsiet gatavs.

## Nosaukums {#friendlyName}

**Ietekme:** nosaukums ar citām pieturzīmēm, nevis apostrofiem (piemēram, *Light #2*), var vispār nenonākt Alexa, tāpēc ierīces nav Alexa lietotnē.

**Risinājums:** pārdēvējiet to, izmantojot tikai burtus, ciparus, atstarpes un apostrofus. Pēc tam lietojiet jauno nosaukumu ar Alexa un atjauniniet rutīnas. Skatiet [ierīču nosaukumi](/help/devices/naming).

## Apraksts {#description}

**Ietekme:** Alexa vajadzīgs 1–128 rakstzīmju apraksts. Kamēr to nenovēršat, Alexa saņem saīsinātu aprakstu vai "Device controlled by Node-RED", ja apraksta nav.

**Risinājums:** ievadiet īsu aprakstu, piemēram, *Lampa pie dīvāna*.

## Ierīces veids {#displayCategories}

**Ietekme:** kamēr to nenovēršat, Alexa tiek paziņots, ka ierīce ir **Papildu/ cits** – veids, ko Google neatbalsta.

**Risinājums:** sarakstā izvēlieties tuvāko veidu.

## Saskarnes {#capabilities}

**Ietekme:** saskarne, ko vietne nepazīst, neko nedara; ierīcei vajadzīga vismaz viena zināma saskarne.

**Risinājums:** sarakstā izvēlieties vismaz vienu saskarni.

## Termostata režīmi {#thermostatModes}

**Ietekme:** kamēr termostatam nav režīma Apsilde vai Dzesēšana, Alexa tiek paziņots, ka tam ir Apsilde.

**Risinājums:** atzīmējiet Apsilde, Dzesēšana vai abus.

## Temperatūras skala {#temperatureScale}

**Ietekme:** kamēr skala nav iestatīta, Alexa un Google tiek paziņota Celsija skala.

**Risinājums:** izvēlieties Celsija vai Fārenheita skalu.

## Temperatūras diapazons {#temperatureRange}

**Ietekme:** Alexa un Google pēc šī diapazona noraida iestatījumus ārpus tā, tāpēc, ja minimums ir lielāks par maksimumu, termostats pārstāj darboties.

**Risinājums:** ievadiet minimumu, kas mazāks par maksimumu, vai atstājiet abus tukšus.

## Krāsu temperatūras diapazons {#colorTemperatureRange}

**Ietekme:** diapazons norāda Alexa un Google, kādus baltās krāsas toņus gaisma var rādīt. Alexa toņi ir no 2200 (silti balts) līdz 7000 (vēsi balts).

**Risinājums:** ievadiet veselus skaitļus no 1000 līdz 10000, minimumu mazāku par maksimumu.

## Pārbaudiet, vai izdevās {#check}

Pēc saglabāšanas atzīme pazūd, un ierīce dažu sekunžu laikā tiek atkal nosūtīta uz Alexa un Google.
