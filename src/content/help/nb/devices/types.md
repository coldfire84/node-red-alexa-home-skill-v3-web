---
title: Enhetstyper og hva hver assistent støtter
summary: Velg riktig type og riktige grensesnitt, og se hva Alexa og Google gjør med dem.
order: 1
source: 1
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Hver enhet har en **enhetstype** (hva den er) og ett eller flere **grensesnitt** (hva den kan gjøre). Typen bestemmer ikonet og ordene assistentene forstår; grensesnittene bestemmer hvilke kommandoer som når flyten din.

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
| Kontaktsensor | Ja | Nei | Dører og vinduer |
| Bevegelsessensor | Ja | Nei | Bevegelsesdetektorer |
| Temperatursensor | Ja | Nei | Inne- eller utetemperatur |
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
| Inngang | "Change the input to HDMI 1 on AV Receiver" | Ja | Sendes ikke videre til Node-RED |
| Kanal | "Change channel to 101 on Lounge TV" | Ja | Sendes ikke videre til Node-RED |
| Avspilling | "Pause Kitchen TV" | Ja | Nei |
| Høyttaler | "Set the volume on AV Receiver to 50" | Ja | Bare volum |
| Høyttaler (enkel) | "Turn up the volume on AV Receiver" | Ja | Nei |
| Kontaktsensor | "Is Kitchen Window open?" | Ja | Nei |
| Bevegelsessensor | Starter en rutine i Alexa | Ja | Nei |
| Temperatursensor | "What is the temperature in the Lounge?" | Ja | Nei |

"Sendes ikke videre til Node-RED": tjenesten mottar disse kommandoene fra Google, men de nåværende Node-RED-nodene (versjon 0.4.68) sender dem ikke videre til flyten din, og viser i stedet advarselen "Google Assistant command unsupported!". Bruk Alexa for dem.

## Greit å vite {#notes}

- **Termostater** trenger modusen Varme eller Kjøling (Alexa krever én av dem). Google bruker alltid grader Celsius, uansett hvilken skala du velger, så bruk Celsius for en termostat du styrer med Google.
- **Område** går fra 0 (lukket) til 100 (åpen) for persienner, og fra 0 til 10 for andre enheter, med lav (1), middels (5) og høy (10).
- **Fargetemperatur** trenger et område i hele kelvin fra 1000 til 10000. Alexas navngitte nyanser går fra 2200 (varmhvit) til 7000 (kaldhvit).
- **Sensorer** tar ikke imot kommandoer. Slå på Rapporter status og send statusen deres fra flyten din.
- Alexas funksjoner varierer mellom land og språk. Amazon viser dem i sin [liste over grensesnitt](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).
