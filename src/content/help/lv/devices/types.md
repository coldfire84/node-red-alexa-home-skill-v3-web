---
title: Ierīču veidi un ko atbalsta katrs asistents
summary: Izvēlieties pareizo veidu un saskarnes un uzziniet, ko ar tām dara Alexa un Google.
order: 1
source: 1
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Katrai ierīcei ir **ierīces veids** (kas tā ir) un viena vai vairākas **saskarnes** (ko tā spēj). Veids nosaka ikonu un vārdus, ko saprot asistenti; saskarnes nosaka, kuras komandas nonāk jūsu plūsmā.

Alexa saņem visas saskarnes. Google saņem saskarnes, kurām ir atbilstoša Google funkcija, un tikai tiem ierīču veidiem, ko Google atbalsta. Atsevišķas ierīces Alexa un Google nav vajadzīgas.

## Ierīču veidi {#types}

| Ierīces veids | Alexa | Google | Piemērots |
|---|---|---|---|
| Gaisma/ spuldze | Jā | Jā | Lampas, spuldzes, LED lentes |
| Viedā kontaktdakša/ rozete | Jā | Jā | Viss, kas pievienots rozetei: ventilatori, sildītāji, tējkannas |
| Viedais slēdzis | Jā | Jā | Sienas slēdži un releji |
| Ventilators | Jā | Jā | Ventilatori ar ātrumiem |
| Iekšējās žalūzijas, Ārējās žalūzijas | Jā | Jā | Žalūzijas, aizkari, markīzes |
| Termostats/ HVAC | Jā | Jā | Apkure, gaisa kondicionēšana |
| Viedā slēdzene | Jā | Jā | Durvju slēdzenes |
| Darbība/ aina | Jā | Jā | Vairākas ierīces vienlaikus ("movie night") |
| Multivide | Jā | Jā | Televizori, multivides atskaņotāji, uztvērēji |
| Skaļrunis | Jā | Jā | Pastiprinātāji un skaļruņi |
| Kontakta sensors | Jā | Nē | Durvis un logi |
| Kustības sensors | Jā | Nē | Kustības detektori |
| Temperatūras sensors | Jā | Nē | Telpas vai āra temperatūra |
| Papildu/ cits | Jā | Nē | Viss pārējais (tikai Alexa) |

## Saskarnes {#interfaces}

| Saskarne | Ko varat teikt | Alexa | Google |
|---|---|---|---|
| Barošana | "Turn on Kitchen Light" | Jā | Jā |
| Spilgtums | "Set Lounge Light to 50%", "Dim Lounge Light" | Jā | Līmeņa iestatīšana |
| Krāsa | "Set Lounge Light to green" | Jā | Jā |
| Krāsu temperatūra | "Set Lounge Light to warm white", "Make it cooler" | Jā | Toņa iestatīšana |
| Procenti | "Set Bedroom Fan to 50%" | Jā | Nē |
| Diapazons | "Open Kitchen Blind", "Set the fan speed to 3" | Jā | Žalūzijas, ventilatori un termostati |
| Termostats | "Set Thermostat to 21 degrees" | Jā | Jā |
| Slēdzene | "Lock Front Door" | Jā | Jā, ar neobligātu PIN |
| Aina | "Turn on Movie Night" | Jā | Jā |
| Ievade | "Change the input to HDMI 1 on AV Receiver" | Jā | Netiek nodots uz Node-RED |
| Kanāls | "Change channel to 101 on Lounge TV" | Jā | Netiek nodots uz Node-RED |
| Atskaņošana | "Pause Kitchen TV" | Jā | Nē |
| Skaļrunis | "Set the volume on AV Receiver to 50" | Jā | Tikai skaļums |
| Skaļrunis (vienkāršs) | "Turn up the volume on AV Receiver" | Jā | Nē |
| Kontakta sensors | "Is Kitchen Window open?" | Jā | Nē |
| Kustības sensors | Palaiž Alexa rutīnu | Jā | Nē |
| Temperatūras sensors | "What is the temperature in the Lounge?" | Jā | Nē |

"Netiek nodots uz Node-RED": pakalpojums šīs Google komandas saņem, bet pašreizējie Node-RED mezgli (versija 0.4.68) tās nenodod jūsu plūsmai, un tā vietā rāda brīdinājumu "Google Assistant command unsupported!". Tām izmantojiet Alexa.

## Kas jāzina {#notes}

- **Termostatiem** vajadzīgs režīms Apsilde vai Dzesēšana (Alexa pieprasa vienu no tiem). Google vienmēr izmanto Celsija grādus neatkarīgi no iestatītās skalas, tāpēc termostatam, ko vadāt ar Google, izmantojiet Celsija skalu.
- **Diapazons** žalūzijām ir no 0 (aizvērts) līdz 100 (atvērts), citām ierīcēm – no 0 līdz 10: zems (1), vidējs (5) un augsts (10).
- **Krāsu temperatūrai** vajadzīgs diapazons veselos kelvinos no 1000 līdz 10000. Alexa nosauktie toņi ir no 2200 (silti balts) līdz 7000 (vēsi balts).
- **Sensori** nepieņem komandas. Ieslēdziet **Ziņot stāvokli** un sūtiet to stāvokli no savas plūsmas.
- Alexa funkcijas atšķiras atkarībā no valsts un valodas. Amazon tās uzskaita savā [saskarņu sarakstā](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).
