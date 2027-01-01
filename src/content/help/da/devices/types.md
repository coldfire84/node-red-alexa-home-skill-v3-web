---
title: Enhedstyper, og hvad hver assistent understøtter
summary: Vælg den rigtige type og de rigtige grænseflader, og se, hvad Alexa og Google gør med dem.
order: 1
source: 7
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Hver enhed har en **enhedstype** (hvad den er) og en eller flere **grænseflader** (hvad den kan). Typen bestemmer ikonet og de ord, assistenterne forstår. Grænsefladerne bestemmer, hvilke kommandoer der når frem til dit flow.

Alexa får alle grænseflader. Google får de grænseflader, der har en tilsvarende funktion i Google, og kun for enhedstyper, som Google understøtter. Du behøver ikke separate enheder til Alexa og Google.

## Enhedstyper {#types}

| Enhedstype | Alexa | Google | God til |
|---|---|---|---|
| Lys/pære | Ja | Ja | Lamper, pærer, LED-strips |
| Smartstik/stikkontakt | Ja | Ja | Alt, der sættes i stikket: ventilatorer, varmeapparater, elkedler |
| Smartkontakt | Ja | Ja | Vægkontakter og relæer |
| Ventilator | Ja | Ja | Ventilatorer med hastigheder |
| Indvendig persienne, Udvendig persienne | Ja | Ja | Persienner, gardiner, markiser |
| Termostat/HVAC | Ja | Ja | Varme, aircondition |
| Smartlås | Ja | Ja | Dørlåse |
| Aktivitet/scene | Ja | Ja | Flere enheder på én gang ("filmaften") |
| Multimedie | Ja | Ja | Tv'er, medieafspillere, receivere |
| Højttaler | Ja | Ja | Forstærkere og højttalere |
| Kontaktsensor | Ja | Ja | Døre og vinduer |
| Bevægelsessensor | Ja | Ja | Bevægelsesdetektorer |
| Temperatur-/fugtighedssensor | Ja | Ja | Temperatur og luftfugtighed inde eller ude |
| Avanceret/andet | Ja | Nej | Alt andet (kun Alexa) |

## Grænseflader {#interfaces}

Eksemplerne er på engelsk, sådan som du siger dem til Alexa. Til Google siger du det samme på dansk.

| Grænseflade | Det kan du sige | Alexa | Google |
|---|---|---|---|
| Tænd/sluk | "Turn on Kitchen Light" | Ja | Ja |
| Lysstyrke | "Set Lounge Light to 50%", "Dim Lounge Light" | Ja | Indstil et niveau |
| Farve | "Set Lounge Light to green" | Ja | Ja |
| Farvetemperatur | "Set Lounge Light to warm white", "Make it cooler" | Ja | Indstil en nuance |
| Procent | "Set Bedroom Fan to 50%" | Ja | Nej |
| Interval | "Open Kitchen Blind", "Set the fan speed to 3" | Ja | Persienner, ventilatorer og termostater |
| Termostat | "Set Thermostat to 21 degrees" | Ja | Ja |
| Lås | "Lock Front Door" | Ja | Ja, med valgfri pinkode |
| Scene | "Turn on Movie Night" | Tænd, og sluk, når det er valgt | Tænd, og sluk, når det er valgt |
| Indgang | "Change the input to HDMI 1 on AV Receiver" | Ja | Ja |
| Kanal | "Change channel to 101 on Lounge TV" | Ja | Efter nummer |
| Afspilning | "Pause Kitchen TV" | Ja | Pause, genoptag, stop, næste, forrige |
| Højttaler | "Set the volume on AV Receiver to 50" | Ja | Lydstyrke og lydløs |
| Højttaler (simpel) | "Turn up the volume on AV Receiver" | Ja | Lydstyrke op og ned, lydløs |
| Kontaktsensor | "Is Kitchen Window open?" | Ja | Ja |
| Bevægelsessensor | Starter en rutine i Alexa | Ja | Vises i Google Home-appen |
| Temperatursensor | "What is the temperature in the Lounge?" | Ja | Ja |
| Fugtighedssensor | Vises sammen med enheden; Alexa har ingen stemmekommandoer til den på sin liste | Ja | Ja |

Version 0.5.0 af Node-RED-noderne sender alle kommandoer i denne tabel videre til dit flow, uanset hvilken assistent der sender dem. Se [beskeder for hver grænseflade](/help/reference/messages) for, hvad der kommer frem. Navnene på indgangene står under [Tv'er og receivere](/help/recipes/locks-scenes-media#inputs).

## Godt at vide {#notes}

- **Termostater** har én ønsket temperatur. Termostater med separate ønskede temperaturer til varme og køling understøttes ikke. De skal have tilstanden Varme eller Køling (Alexa kræver en af dem). Temperaturer når dit flow i enhedens egen skala, både fra Alexa og fra Google. En termostat i Fahrenheit, som du bruger med Google, kræver version 0.6.0 af Node-RED-noderne.
- **Interval** går fra 0 (lukket) til 100 (åben) for persienner og fra 0 til 10 for andre enheder, med lav (1), middel (5) og høj (10).
- **Vis som gardin i Google Home** (for Indvendig persienne) sender persiennen til Google som et gardin, der tager de samme kommandoer. Alexa får stadig en persienne.
- **Farvetemperatur** skal have et interval i hele kelvin fra 1000 til 10000. Alexas navngivne nuancer går fra 2200 (varm hvid) til 7000 (kold hvid).
- **Højttaler (simpel)** kan ikke indstilles til en bestemt lydstyrke. Alexa og Google skruer op eller ned i trin.
- **Kan slukkes** (for Aktivitet/scene) gør, at du kan slukke en scene med stemmen. Se [sluk en scene](/help/recipes/locks-scenes-media#scene-off).
- **Højttaler (simpel)** med Google og **Kan slukkes** kræver version 0.5.0 af Node-RED-noderne. De tilbydes, når tjenesten har set en bridge med den version på din konto og ingen ældre.
- **Sensorer** modtager ingen kommandoer. Slå Rapportér status til, og send deres status fra dit flow. Google viser en sensor, når tjenesten har sendt din enhedsliste til Google, og dens måling, når dit flow har meldt en.
- En termostats temperaturinterval sendes også til Google, så Google kun tilbyder temperaturer inden for det.
- **Luftfugtighed** kan tilføjes til en temperatursensor eller en termostat. Det kræver version 0.6.0 af Node-RED-noderne, som sender `humidity` til tjenesten.
- Alexas funktioner varierer efter land og sprog. Amazon viser dem på sin [liste over grænseflader](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).

## Navne i dokumentationen fra Alexa og Google {#names}

Amazon og Google har hver deres eget navn for hver grænseflade. Brug disse navne til at slå dem op i udviklerdokumentationen fra [Alexa](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html) og [Google](https://developers.home.google.com/cloud-to-cloud/traits).

| Grænseflade | Alexa-grænseflade | Google-trait |
|---|---|---|
| Tænd/sluk | `Alexa.PowerController` | `OnOff` |
| Lysstyrke | `Alexa.BrightnessController` | `Brightness` |
| Farve | `Alexa.ColorController` | `ColorSetting` |
| Farvetemperatur | `Alexa.ColorTemperatureController` | `ColorSetting` |
| Procent | `Alexa.PercentageController` | ingen |
| Interval | `Alexa.RangeController` | `OpenClose` (persienner), `FanSpeed` (ventilatorer og termostater) |
| Termostat | `Alexa.ThermostatController`, én ønsket temperatur | `TemperatureSetting` |
| Lås | `Alexa.LockController` | `LockUnlock` |
| Scene | `Alexa.SceneController` | `Scene` |
| Indgang | `Alexa.InputController` | `InputSelector` |
| Kanal | `Alexa.ChannelController` | `Channel` |
| Afspilning | `Alexa.PlaybackController` | `TransportControl`, `MediaState` |
| Højttaler | `Alexa.Speaker` | `Volume` |
| Højttaler (simpel) | `Alexa.StepSpeaker` | `Volume` (kun én vej, uden lydstyrkeniveau) |
| Kontaktsensor | `Alexa.ContactSensor` | `OpenClose` |
| Bevægelsessensor | `Alexa.MotionSensor` | `OccupancySensing` |
| Temperatursensor | `Alexa.TemperatureSensor` | `TemperatureSetting` (rumtemperatur) |
| Fugtighedssensor | `Alexa.HumiditySensor` | `HumiditySetting` (sensorer), `TemperatureSetting` (termostater) |
