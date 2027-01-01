---
title: Enhetstyper og hva hver assistent støtter
summary: Velg riktig type og riktige grensesnitt, og se hva Alexa og Google gjør med dem.
order: 1
source: 6
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Hver enhet har en **enhetstype** (hva den er) og ett eller flere **grensesnitt** (hva den kan gjøre). Typen bestemmer ikonet og ordene assistentene forstår. Grensesnittene bestemmer hvilke kommandoer som når flyten din.

Alexa får alle grensesnitt. Google får grensesnittene som har en tilsvarende funksjon i Google, og bare for enhetstyper som Google støtter. Du trenger ikke egne enheter for Alexa og Google.

## Enhetstyper {#types}

| Enhetstype | Alexa | Google | Passer til |
|---|---|---|---|
| Lys/pære | Ja | Ja | Lamper, pærer, LED-lister |
| Smartplugg/stikkontakt | Ja | Ja | Alt som er plugget inn: vifter, ovner, vannkokere |
| Smartbryter | Ja | Ja | Veggbrytere og releer |
| Vifte | Ja | Ja | Vifter med hastigheter |
| Innvendig persienne, Utvendig persienne | Ja | Ja | Persienner, gardiner, markiser |
| Termostat/varmepumpe | Ja | Ja | Oppvarming, klimaanlegg |
| Smartlås | Ja | Ja | Dørlåser |
| Aktivitet/scene | Ja | Ja | Flere enheter samtidig ("filmkveld") |
| Multimedier | Ja | Ja | TV-er, mediespillere, receivere |
| Høyttaler | Ja | Ja | Forsterkere og høyttalere |
| Kontaktsensor | Ja | Ja | Dører og vinduer |
| Bevegelsessensor | Ja | Nei | Bevegelsesdetektorer |
| Temperatur-/fuktighetssensor | Ja | Nei | Temperatur og luftfuktighet inne eller ute |
| Avansert/annet | Ja | Nei | Alt annet (bare Alexa) |

## Grensesnitt {#interfaces}

Eksemplene er på engelsk, slik du sier dem til Alexa. Til Google sier du det samme på norsk.

| Grensesnitt | Dette kan du si | Alexa | Google |
|---|---|---|---|
| Strøm | "Turn on Kitchen Light" | Ja | Ja |
| Lysstyrke | "Set Lounge Light to 50%", "Dim Lounge Light" | Ja | Angi et nivå |
| Farge | "Set Lounge Light to green" | Ja | Ja |
| Fargetemperatur | "Set Lounge Light to warm white", "Make it cooler" | Ja | Angi en nyanse |
| Prosent | "Set Bedroom Fan to 50%" | Ja | Nei |
| Område | "Open Kitchen Blind", "Set the fan speed to 3" | Ja | Persienner, vifter og termostater |
| Termostat | "Set Thermostat to 21 degrees" | Ja | Ja |
| Lås | "Lock Front Door" | Ja | Ja, med valgfri PIN-kode |
| Scene | "Turn on Movie Night" | Ja | Ja |
| Inngang | "Change the input to HDMI 1 on AV Receiver" | Ja | Ja |
| Kanal | "Change channel to 101 on Lounge TV" | Ja | Etter nummer |
| Avspilling | "Pause Kitchen TV" | Ja | Pause, fortsett, stopp, neste, forrige |
| Høyttaler | "Set the volume on AV Receiver to 50" | Ja | Volum og lyd av |
| Høyttaler (enkel) | "Turn up the volume on AV Receiver" | Ja | Nei |
| Kontaktsensor | "Is Kitchen Window open?" | Ja | Ja |
| Bevegelsessensor | Starter en rutine i Alexa | Ja | Nei |
| Temperatursensor | "What is the temperature in the Lounge?" | Ja | Nei |
| Fuktighetssensor | Vises sammen med enheten; Alexa har ingen talekommandoer for den | Ja | Bare termostater |

Versjon 0.5.0 av Node-RED-nodene sender alle kommandoene i denne tabellen videre til flyten din, uansett hvilken assistent som sender dem. Se [meldinger for hvert grensesnitt](/help/reference/messages) for hva som kommer fram. Navnene på inngangene står under [TV-er og receivere](/help/recipes/locks-scenes-media#inputs).

## Greit å vite {#notes}

- **Termostater** har én måltemperatur. Termostater med egne måltemperaturer for oppvarming og kjøling støttes ikke. De trenger modusen Varme eller Kjøling (Alexa krever én av dem). Temperaturer kommer til flowen din i enhetens egen skala, både fra Alexa og fra Google. En termostat i Fahrenheit som du bruker med Google, trenger versjon 0.6.0 av Node-RED-nodene.
- **Område** går fra 0 (lukket) til 100 (åpen) for persienner, og fra 0 til 10 for andre enheter, med lav (1), middels (5) og høy (10).
- **Vis som gardin i Google Home** (for Innvendig persienne) sender persiennen til Google som en gardin, som tar de samme kommandoene. Alexa får fortsatt en persienne.
- **Fargetemperatur** trenger et område i hele kelvin fra 1000 til 10000. Alexas navngitte nyanser går fra 2200 (varmhvit) til 7000 (kaldhvit).
- **Høyttaler (enkel)** kan ikke settes til et bestemt volum. Alexa skrur opp eller ned i trinn.
- **Sensorer** tar ikke imot kommandoer. Slå på Rapporter status og send statusen deres fra flyten din.
- **Luftfuktighet** kan legges til en temperatursensor eller en termostat. Det krever versjon 0.6.0 av Node-RED-nodene, som sender `humidity` til tjenesten.
- Alexas funksjoner varierer mellom land og språk. Amazon viser dem i sin [liste over grensesnitt](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).

## Navn i dokumentasjonen til Alexa og Google {#names}

Amazon og Google har hvert sitt navn på hvert grensesnitt. Bruk disse navnene for å slå dem opp i utviklerdokumentasjonen til [Alexa](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html) og [Google](https://developers.home.google.com/cloud-to-cloud/traits).

| Grensesnitt | Alexa-grensesnitt | Google-trait |
|---|---|---|
| Strøm | `Alexa.PowerController` | `OnOff` |
| Lysstyrke | `Alexa.BrightnessController` | `Brightness` |
| Farge | `Alexa.ColorController` | `ColorSetting` |
| Fargetemperatur | `Alexa.ColorTemperatureController` | `ColorSetting` |
| Prosent | `Alexa.PercentageController` | ingen |
| Område | `Alexa.RangeController` | `OpenClose` (persienner), `FanSpeed` (vifter og termostater) |
| Termostat | `Alexa.ThermostatController`, én måltemperatur | `TemperatureSetting` |
| Lås | `Alexa.LockController` | `LockUnlock` |
| Scene | `Alexa.SceneController` | `Scene` |
| Inngang | `Alexa.InputController` | `InputSelector` |
| Kanal | `Alexa.ChannelController` | `Channel` |
| Avspilling | `Alexa.PlaybackController` | `TransportControl`, `MediaState` |
| Høyttaler | `Alexa.Speaker` | `Volume` |
| Høyttaler (enkel) | `Alexa.StepSpeaker` | ingen |
| Kontaktsensor | `Alexa.ContactSensor` | `OpenClose` |
| Bevegelsessensor | `Alexa.MotionSensor` | ingen |
| Temperatursensor | `Alexa.TemperatureSensor` | ingen |
| Fuktighetssensor | `Alexa.HumiditySensor` | `TemperatureSetting` (luftfuktighet i rommet, termostater) |
