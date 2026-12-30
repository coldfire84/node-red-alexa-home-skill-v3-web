---
title: Enhedstyper, og hvad hver assistent understøtter
summary: Vælg den rigtige type og de rigtige grænseflader, og se, hvad Alexa og Google gør med dem.
order: 1
source: 2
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
| Kontaktsensor | Ja | Nej | Døre og vinduer |
| Bevægelsessensor | Ja | Nej | Bevægelsesdetektorer |
| Temperatursensor | Ja | Nej | Inde- eller udetemperatur |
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
| Scene | "Turn on Movie Night" | Ja | Ja |
| Indgang | "Change the input to HDMI 1 on AV Receiver" | Ja | Sendes ikke videre til Node-RED |
| Kanal | "Change channel to 101 on Lounge TV" | Ja | Sendes ikke videre til Node-RED |
| Afspilning | "Pause Kitchen TV" | Ja | Nej |
| Højttaler | "Set the volume on AV Receiver to 50" | Ja | Kun lydstyrke |
| Højttaler (simpel) | "Turn up the volume on AV Receiver" | Ja | Nej |
| Kontaktsensor | "Is Kitchen Window open?" | Ja | Nej |
| Bevægelsessensor | Starter en rutine i Alexa | Ja | Nej |
| Temperatursensor | "What is the temperature in the Lounge?" | Ja | Nej |

"Sendes ikke videre til Node-RED": tjenesten modtager disse kommandoer fra Google, men de nuværende Node-RED-noder (version 0.4.68) sender dem ikke videre til dit flow og viser i stedet advarslen "Google Assistant command unsupported!". Brug Alexa til dem.

## Godt at vide {#notes}

- **Termostater** skal have tilstanden Varme eller Køling (Alexa kræver en af dem). Google bruger altid grader Celsius, uanset hvilken skala du vælger, så brug Celsius til en termostat, du styrer med Google.
- **Interval** går fra 0 (lukket) til 100 (åben) for persienner og fra 0 til 10 for andre enheder, med lav (1), middel (5) og høj (10).
- **Farvetemperatur** skal have et interval i hele kelvin fra 1000 til 10000. Alexas navngivne nuancer går fra 2200 (varm hvid) til 7000 (kold hvid).
- **Sensorer** modtager ingen kommandoer. Slå Rapportér status til, og send deres status fra dit flow.
- Alexas funktioner varierer efter land og sprog. Amazon viser dem på sin [liste over grænseflader](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).
