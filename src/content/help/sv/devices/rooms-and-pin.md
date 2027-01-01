---
title: Rum och pinkoder (Google)
summary: Föreslå ett rum för Google Home, och kräv en pinkod innan Google låser upp en dörr.
order: 4
source: 2
contexts: device-form
related: devices/types, start/connect-google
---

## Rumstips {#room}

**Rumstips för Google** i enhetsformuläret föreslår ett rum, till exempel *Kök*, när Google Home lägger till enheten. Du kan ändå flytta enheten till ett annat rum i Google Home-appen. Alexa använder det inte: lägg i stället enheten i en grupp i Alexa-appen.

## Pinkoder {#pin}

Slå på **2FA för Google Home** och ange en pinkod, så frågar Google efter den innan ett kommando utförs på enheten. Ett lås som du styr med Google måste ha en pinkod.

- Google frågar efter din säkerhetskod och du säger pinkoden.
- Alexa använder inte den här pinkoden. Ställ in röstkoder för lås i Alexa-appen.
- Pinkoden stannar på den här webbplatsen: den skickas inte till Google eller till Node-RED. Webbplatsen kontrollerar den när Google begär ett kommando.
- PIN-koden har 4 till 8 siffror. En PIN-kod som sattes före den här regeln fungerar tills du byter den.
- Efter 5 felaktiga PIN-koder för ett lås på 15 minuter, eller 20 på ditt konto på en dag, pausar Google kommandon som behöver PIN-koden. Mina enheter visar när de fungerar igen. En ny PIN-kod för låset häver pausen direkt.
