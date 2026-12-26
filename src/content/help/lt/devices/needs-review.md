---
title: „Reikia peržiūrėti“: ką tai reiškia ir kaip tai ištaisyti
summary: Įrenginius, išsaugotus prieš dabartines patikras, gali tekti pakeisti. Šiame puslapyje rasite kiekvieną problemą ir jos sprendimą.
order: 3
source: 1
contexts: needs-review-chip
related: devices/naming, troubleshoot/missing-device
---

Žyma **Reikia peržiūrėti** šalia įrenginio puslapyje **Mano įrenginiai** reiškia, kad įrenginys buvo išsaugotas anksčiau, nei svetainė pradėjo tikrinti įrenginius taip, kaip dabar. Dauguma tokių įrenginių toliau veikia. Dėl kai kurių problemų įrenginys nepatenka į Alexa, kol jų neištaisote.

Pasirinkite žymą, kad atidarytumėte įrenginio formą ties jo problemų sąrašu. Galite išsaugoti kitus pakeitimus, o problemas ištaisyti, kai būsite pasiruošę.

## Pavadinimas {#friendlyName}

**Poveikis:** pavadinimas su kitais nei apostrofai skyrybos ženklais (pavyzdžiui, *Light #2*) gali visai nepasiekti Alexa, todėl įrenginio nėra Alexa programėlėje.

**Sprendimas:** pervadinkite jį naudodami tik raides, skaičius, tarpus ir apostrofus. Tada su Alexa naudokite naują pavadinimą ir atnaujinkite rutinas. Žr. [įrenginių pavadinimai](/help/devices/naming).

## Aprašas {#description}

**Poveikis:** Alexa reikia 1–128 simbolių aprašo. Kol to neištaisysite, Alexa gauna sutrumpintą aprašą arba „Device controlled by Node-RED“, jei aprašo nėra.

**Sprendimas:** įveskite trumpą aprašą, pavyzdžiui, *Lempa prie sofos*.

## Įrenginio tipas {#displayCategories}

**Poveikis:** kol to neištaisysite, Alexa pranešama, kad įrenginys yra **Išplėstinis / kitas** – tokio tipo Google nepalaiko.

**Sprendimas:** sąraše pasirinkite artimiausią tipą.

## Sąsajos {#capabilities}

**Poveikis:** svetainei nežinoma sąsaja nieko nedaro; įrenginys turi turėti bent vieną žinomą sąsają.

**Sprendimas:** sąraše pasirinkite bent vieną sąsają.

## Termostato režimai {#thermostatModes}

**Poveikis:** kol termostatas neturi režimo Šildymas ar Vėsinimas, Alexa pranešama, kad jis turi Šildymas.

**Sprendimas:** pažymėkite Šildymas, Vėsinimas arba abu.

## Temperatūros skalė {#temperatureScale}

**Poveikis:** kol skalė nenustatyta, Alexa ir Google pranešama Celsijaus skalė.

**Sprendimas:** pasirinkite Celsijaus arba Farenheito skalę.

## Temperatūros diapazonas {#temperatureRange}

**Poveikis:** Alexa ir Google pagal šį diapazoną atmeta už jo ribų esančias reikšmes, todėl jei minimumas didesnis už maksimumą, termostatas neveikia.

**Sprendimas:** įveskite minimumą, mažesnį už maksimumą, arba palikite abu laukus tuščius.

## Spalvos temperatūros diapazonas {#colorTemperatureRange}

**Poveikis:** diapazonas nurodo Alexa ir Google, kokius baltos spalvos atspalvius šviestuvas gali rodyti. Alexa atspalviai yra nuo 2200 (šilta balta) iki 7000 (šalta balta).

**Sprendimas:** įveskite sveikuosius skaičius nuo 1000 iki 10000, minimumą mažesnį už maksimumą.

## Patikrinkite, ar pavyko {#check}

Išsaugojus žyma dingsta, o įrenginys per kelias sekundes vėl nusiunčiamas į Alexa ir Google.
