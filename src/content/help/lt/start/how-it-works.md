---
title: Kaip tai veikia
summary: Kas vyksta nuo „Alexa, turn on the lamp“ iki jūsų Node-RED srauto.
order: 1
source: 2
---

Ši svetainė sujungia Alexa ir Google Home su jūsų Node-RED. Čia aprašote savo įrenginius, susiejate Alexa arba Google paskyrą, o Node-RED kiekvieną komandą gauna kaip pranešimą, į kurį jūsų srautas gali reaguoti.

```sources
```

```diagram
voice | Jūs sakote | „Alexa, turn on the lamp“
cloud | Alexa arba Google | Siunčia komandą šiai svetainei
server | Ši svetainė | Saugiu ryšiu perduoda ją jūsų Node-RED
workflow | Jūsų srautas | Gauna msg.command ir msg.payload
light-bulb | Jūsų įrenginys | Įsijungia, o tada jūsų srautas gali pranešti jo naują būseną
```

## Ko jums reikia {#what-you-need}

- Node-RED, veikiančio namų serveryje, nedideliame vienos plokštės kompiuteryje ar bet kuriame nuolat įjungtame kompiuteryje.
- Alexa arba Google Home programėlės telefone.
- Ko nors, ką valdysite: išmaniųjų kištukų, šviestuvų ar bet ko, su kuo Node-RED gali susikalbėti. Pradėti galite be jokios įrangos. Pirmasis srautas tik parodo komandą Node-RED.

## Žingsniai {#steps}

1. Susikurkite ir patvirtinkite paskyrą.
2. Šioje svetainėje pridėkite pirmąjį įrenginį.
3. Įdiekite Node-RED mazgus ir prisijunkite savo paskyra.
4. Prijunkite Alexa, Google Home arba abu.
5. Sukurkite pirmąjį srautą ir išbandykite balso komandą.

Kiekvienas žingsnis užtrunka kelias minutes. Kitą asistentą galėsite pridėti bet kada vėliau.
