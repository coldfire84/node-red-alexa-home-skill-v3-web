---
title: Ierīču veidi un ko atbalsta katrs asistents
summary: Izvēlieties pareizo veidu un saskarnes un uzziniet, ko ar tām dara Alexa un Google.
order: 1
source: 7
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Katrai ierīcei ir **ierīces veids** (kas tā ir) un viena vai vairākas **saskarnes** (ko tā spēj). Veids nosaka ikonu un vārdus, ko saprot asistenti. Saskarnes nosaka, kuras komandas nonāk jūsu plūsmā.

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
| Kontakta sensors | Jā | Jā | Durvis un logi |
| Kustības sensors | Jā | Jā | Kustības detektori |
| Temperatūras/mitruma sensors | Jā | Jā | Telpas vai āra temperatūra un mitrums |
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
| Aina | "Turn on Movie Night" | Ieslēgšana, un izslēgšana, ja iestatīts | Ieslēgšana, un izslēgšana, ja iestatīts |
| Ievade | "Change the input to HDMI 1 on AV Receiver" | Jā | Jā |
| Kanāls | "Change channel to 101 on Lounge TV" | Jā | Pēc numura |
| Atskaņošana | "Pause Kitchen TV" | Jā | Pauze, turpināt, apturēt, nākamais, iepriekšējais |
| Skaļrunis | "Set the volume on AV Receiver to 50" | Jā | Skaļums un skaņas izslēgšana |
| Skaļrunis (vienkāršs) | "Turn up the volume on AV Receiver" | Jā | Skaļuma palielināšana un samazināšana, skaņas izslēgšana |
| Kontakta sensors | "Is Kitchen Window open?" | Jā | Jā |
| Kustības sensors | Palaiž Alexa rutīnu | Jā | Parādīts Google Home lietotnē |
| Temperatūras sensors | "What is the temperature in the Lounge?" | Jā | Jā |
| Mitruma sensors | Parādīts kopā ar ierīci; Alexa tam nenorāda nevienu balss pieprasījumu | Jā | Jā |

Node-RED mezglu versija 0.5.0 nodod jūsu plūsmai katru šīs tabulas komandu neatkarīgi no tā, kurš asistents to sūta. Ko saņemat, skatiet [katras saskarnes ziņojumos](/help/reference/messages). Ievažu nosaukumi ir sadaļā [Televizori un uztvērēji](/help/recipes/locks-scenes-media#inputs).

## Kas jāzina {#notes}

- **Termostatiem** ir viena mērķa temperatūra. Termostati ar atsevišķām apsildes un dzesēšanas mērķa temperatūrām netiek atbalstīti. Tiem vajadzīgs režīms Apsilde vai Dzesēšana (Alexa pieprasa vienu no tiem). Temperatūras jūsu plūsmā nonāk ierīces skalā – gan no Alexa, gan no Google. Fārenheita termostatam, ko izmantojat ar Google, vajadzīga Node-RED mezglu versija 0.6.0.
- **Diapazons** žalūzijām ir no 0 (aizvērts) līdz 100 (atvērts), citām ierīcēm no 0 līdz 10: zems (1), vidējs (5) un augsts (10).
- **Rādīt kā aizkaru Google Home** (Iekšējās žalūzijas) nosūta žalūzijas uz Google kā aizkaru, kas pieņem tās pašas komandas. Alexa joprojām saņem žalūzijas.
- **Krāsu temperatūrai** vajadzīgs diapazons veselos kelvinos no 1000 līdz 10000. Alexa nosauktie toņi ir no 2200 (silti balts) līdz 7000 (vēsi balts).
- **Skaļrunim (vienkāršam)** nevar iestatīt skaļumu. Alexa un Google to palielina vai samazina soļos.
- **Var izslēgt** (Darbība/ aina) ļauj ainai teikt "turn off". Skatiet [ainas izslēgšana](/help/recipes/locks-scenes-media#scene-off).
- Lai darbotos **Skaļrunis (vienkāršs)** ar Google un **Var izslēgt**, vajadzīga Node-RED mezglu versija 0.5.0. Tās tiek piedāvātas, kad pakalpojums jūsu kontā ir redzējis bridge ar šo versiju un nevienu vecāku.
- **Sensori** nepieņem komandas. Ieslēdziet **Ziņot stāvokli** un sūtiet to stāvokli no savas plūsmas. Google parāda sensoru, kad pakalpojums ir nosūtījis Google jūsu ierīču sarakstu, un tā rādījumu, kad jūsu plūsma to ir ziņojusi.
- Termostata temperatūras diapazons tiek nosūtīts arī uz Google, tāpēc Google piedāvā tikai temperatūras šajā diapazonā.
- **Mitrums** var tikt pievienots temperatūras sensoram vai termostatam. Tam vajadzīga Node-RED mezglu versija 0.6.0, kas sūta `humidity` pakalpojumam.
- Alexa funkcijas atšķiras atkarībā no valsts un valodas. Amazon tās uzskaita savā [saskarņu sarakstā](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).

## Nosaukumi Alexa un Google dokumentācijā {#names}

Amazon un Google katrai saskarnei ir savs nosaukums. Pēc šiem nosaukumiem meklējiet tās [Alexa](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html) un [Google](https://developers.home.google.com/cloud-to-cloud/traits) izstrādātāju dokumentācijā.

| Saskarne | Alexa saskarne | Google īpašība |
|---|---|---|
| Barošana | `Alexa.PowerController` | `OnOff` |
| Spilgtums | `Alexa.BrightnessController` | `Brightness` |
| Krāsa | `Alexa.ColorController` | `ColorSetting` |
| Krāsu temperatūra | `Alexa.ColorTemperatureController` | `ColorSetting` |
| Procenti | `Alexa.PercentageController` | nav |
| Diapazons | `Alexa.RangeController` | `OpenClose` (žalūzijas), `FanSpeed` (ventilatori un termostati) |
| Termostats | `Alexa.ThermostatController`, viena iestatītā vērtība | `TemperatureSetting` |
| Slēdzene | `Alexa.LockController` | `LockUnlock` |
| Aina | `Alexa.SceneController` | `Scene` |
| Ievade | `Alexa.InputController` | `InputSelector` |
| Kanāls | `Alexa.ChannelController` | `Channel` |
| Atskaņošana | `Alexa.PlaybackController` | `TransportControl`, `MediaState` |
| Skaļrunis | `Alexa.Speaker` | `Volume` |
| Skaļrunis (vienkāršs) | `Alexa.StepSpeaker` | `Volume` (vienvirziena, bez skaļuma līmeņa) |
| Kontakta sensors | `Alexa.ContactSensor` | `OpenClose` |
| Kustības sensors | `Alexa.MotionSensor` | `OccupancySensing` |
| Temperatūras sensors | `Alexa.TemperatureSensor` | `TemperatureSetting` (telpas temperatūra) |
| Mitruma sensors | `Alexa.HumiditySensor` | `HumiditySetting` (sensori), `TemperatureSetting` (termostati) |
