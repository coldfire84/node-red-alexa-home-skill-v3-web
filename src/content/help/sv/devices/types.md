---
title: Enhetstyper och vad varje assistent stöder
summary: Välj rätt typ och gränssnitt, och se vad Alexa och Google gör med dem.
order: 1
source: 7
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Varje enhet har en **enhetstyp** (vad den är) och ett eller flera **gränssnitt** (vad den kan göra). Typen avgör ikonen och vilka ord assistenterna förstår. Gränssnitten avgör vilka kommandon som når ditt flöde.

Alexa får alla gränssnitt. Google får de gränssnitt som har en motsvarande funktion i Google, och bara för enhetstyper som Google stöder. Du behöver inte separata enheter för Alexa och Google.

## Enhetstyper {#types}

| Enhetstyp | Alexa | Google | Passar för |
|---|---|---|---|
| Lampa/glödlampa | Ja | Ja | Lampor, glödlampor, LED-slingor |
| Smart kontakt/uttag | Ja | Ja | Allt som är inkopplat: fläktar, element, vattenkokare |
| Smart strömbrytare | Ja | Ja | Väggbrytare och reläer |
| Fläkt | Ja | Ja | Fläktar med hastigheter |
| Invändig persienn, Utvändig persienn | Ja | Ja | Persienner, gardiner, markiser |
| Termostat/klimatanläggning | Ja | Ja | Värme, luftkonditionering |
| Smart lås | Ja | Ja | Dörrlås |
| Aktivitet/scen | Ja | Ja | Flera enheter på en gång ("filmkväll") |
| Multimediaenhet | Ja | Ja | Tv-apparater, mediaspelare, receivrar |
| Högtalare | Ja | Ja | Förstärkare och högtalare |
| Kontaktsensor | Ja | Ja | Dörrar och fönster |
| Rörelsesensor | Ja | Ja | Rörelsedetektorer |
| Temperatur-/fuktsensor | Ja | Ja | Inomhus- eller utomhustemperatur och luftfuktighet |
| Avancerat/annat | Ja | Nej | Allt annat (endast Alexa) |

## Gränssnitt {#interfaces}

Exemplen är på engelska, som du säger dem till Alexa. Till Google säger du samma sak på svenska.

| Gränssnitt | Det du kan säga | Alexa | Google |
|---|---|---|---|
| Ström | "Turn on Kitchen Light" | Ja | Ja |
| Ljusstyrka | "Set Lounge Light to 50%", "Dim Lounge Light" | Ja | Ställa in en nivå |
| Färg | "Set Lounge Light to green" | Ja | Ja |
| Färgtemperatur | "Set Lounge Light to warm white", "Make it cooler" | Ja | Ställa in en nyans |
| Procent | "Set Bedroom Fan to 50%" | Ja | Nej |
| Intervall | "Open Kitchen Blind", "Set the fan speed to 3" | Ja | Persienner, fläktar och termostater |
| Termostat | "Set Thermostat to 21 degrees" | Ja | Ja |
| Lås | "Lock Front Door" | Ja | Ja, med valfri pinkod |
| Scen | "Turn on Movie Night" | Slå på, och av när det är valt | Slå på, och av när det är valt |
| Ingång | "Change the input to HDMI 1 on AV Receiver" | Ja | Ja |
| Kanal | "Change channel to 101 on Lounge TV" | Ja | Efter nummer |
| Uppspelning | "Pause Kitchen TV" | Ja | Paus, återuppta, stopp, nästa, föregående |
| Högtalare | "Set the volume on AV Receiver to 50" | Ja | Volym och ljud av |
| Högtalare (enkel) | "Turn up the volume on AV Receiver" | Ja | Volym upp och ned, ljud av |
| Kontaktsensor | "Is Kitchen Window open?" | Ja | Ja |
| Rörelsesensor | Startar en rutin i Alexa | Ja | Visas i Google Home-appen |
| Temperatursensor | "What is the temperature in the Lounge?" | Ja | Ja |
| Fuktsensor | Visas med enheten; Alexa har inga röstkommandon för den | Ja | Ja |

Version 0.5.0 av Node-RED-noderna skickar vidare varje kommando i den här tabellen till ditt flöde, oavsett vilken assistent som skickar det. Se [meddelanden för varje gränssnitt](/help/reference/messages) för vad som kommer fram. Ingångarnas namn finns under [Tv-apparater och receivrar](/help/recipes/locks-scenes-media#inputs).

## Bra att veta {#notes}

- **Termostater** har en måltemperatur. Termostater med separata måltemperaturer för värme och kyla stöds inte. De behöver läget Värme eller Kyla (Alexa kräver ett av dem). Temperaturer når ditt flöde i enhetens egen skala, både från Alexa och från Google. En termostat i Fahrenheit som du använder med Google behöver version 0.6.0 av Node-RED-noderna.
- **Intervall** går från 0 (stängd) till 100 (öppen) för persienner, och från 0 till 10 för andra enheter, med låg (1), medel (5) och hög (10).
- **Visa som gardin i Google Home** (för Invändig persienn) skickar persiennen till Google som en gardin, som tar emot samma kommandon. Alexa får fortfarande en persienn.
- **Färgtemperatur** behöver ett intervall i hela kelvin från 1000 till 10000. Alexas namngivna nyanser går från 2200 (varmvitt) till 7000 (kallvitt).
- **Högtalare (enkel)** kan inte ställas in på en viss volym. Alexa och Google höjer eller sänker den i steg.
- **Kan stängas av** (för Aktivitet/scen) låter dig be Alexa eller Google stänga av en scen. Se [stänga av en scen](/help/recipes/locks-scenes-media#scene-off).
- **Högtalare (enkel)** med Google, och **Kan stängas av**, kräver version 0.5.0 av Node-RED-noderna. De erbjuds när tjänsten har sett en bridge med den versionen på ditt konto, och ingen äldre.
- **Sensorer** tar inte emot kommandon. Slå på Rapportera status och skicka deras status från ditt flöde. Google visar en sensor när tjänsten har skickat din enhetslista till Google, och dess värde när ditt flöde har rapporterat ett.
- En termostats temperaturintervall skickas också till Google, så Google erbjuder bara temperaturer inom det.
- **Luftfuktighet** kan läggas till på en temperatursensor eller en termostat. Det kräver version 0.6.0 av Node-RED-noderna, som skickar `humidity` till tjänsten.
- Alexas funktioner varierar mellan länder och språk. Amazon listar dem i sin [lista över gränssnitt](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).

## Namn i dokumentationen för Alexa och Google {#names}

Amazon och Google har var sitt namn på varje gränssnitt. Använd de här namnen för att slå upp dem i utvecklardokumentationen för [Alexa](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html) och [Google](https://developers.home.google.com/cloud-to-cloud/traits).

| Gränssnitt | Alexa-gränssnitt | Google-trait |
|---|---|---|
| Ström | `Alexa.PowerController` | `OnOff` |
| Ljusstyrka | `Alexa.BrightnessController` | `Brightness` |
| Färg | `Alexa.ColorController` | `ColorSetting` |
| Färgtemperatur | `Alexa.ColorTemperatureController` | `ColorSetting` |
| Procent | `Alexa.PercentageController` | inget |
| Intervall | `Alexa.RangeController` | `OpenClose` (persienner), `FanSpeed` (fläktar och termostater) |
| Termostat | `Alexa.ThermostatController`, en måltemperatur | `TemperatureSetting` |
| Lås | `Alexa.LockController` | `LockUnlock` |
| Scen | `Alexa.SceneController` | `Scene` |
| Ingång | `Alexa.InputController` | `InputSelector` |
| Kanal | `Alexa.ChannelController` | `Channel` |
| Uppspelning | `Alexa.PlaybackController` | `TransportControl`, `MediaState` |
| Högtalare | `Alexa.Speaker` | `Volume` |
| Högtalare (enkel) | `Alexa.StepSpeaker` | `Volume` (enkelriktat, utan volymnivå) |
| Kontaktsensor | `Alexa.ContactSensor` | `OpenClose` |
| Rörelsesensor | `Alexa.MotionSensor` | `OccupancySensing` |
| Temperatursensor | `Alexa.TemperatureSensor` | `TemperatureSetting` (rumstemperatur) |
| Fuktsensor | `Alexa.HumiditySensor` | `HumiditySetting` (sensorer), `TemperatureSetting` (termostater) |
