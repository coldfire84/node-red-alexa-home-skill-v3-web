---
title: Rum og pinkoder (Google)
summary: Foreslå et rum til Google Home, og kræv en pinkode, før Google låser en dør op.
order: 4
source: 2
contexts: device-form
related: devices/types, start/connect-google
---

## Rumforslag {#room}

**Rumforslag til Google** i enhedsformularen foreslår et rum, for eksempel *Køkken*, når Google Home tilføjer enheden. Du kan stadig flytte enheden til et andet rum i Google Home-appen. Alexa bruger det ikke: sæt i stedet enheden i en gruppe i Alexa-appen.

## Pinkoder {#pin}

Slå **Google Home-2FA** til, og angiv en pinkode, så spørger Google efter den, før en kommando udføres på enheden. En lås, som du styrer med Google, skal have en pinkode.

- Google spørger efter din sikkerhedskode, og du siger pinkoden.
- Alexa bruger ikke denne pinkode. Opsæt stemmekoder til låse i Alexa-appen.
- Pinkoden bliver på dette websted: den sendes ikke til Google eller til Node-RED. Webstedet tjekker den, når Google beder om en kommando.
- Pinkoden har 4 til 8 cifre. En pinkode, der blev sat før denne regel, virker stadig, indtil du skifter den.
- Efter 5 forkerte pinkoder til en lås på 15 minutter, eller 20 på din konto på en dag, sætter Google kommandoer, der kræver pinkoden, på pause. Mine enheder viser, hvornår de virker igen. En ny pinkode til låsen ophæver pausen med det samme.
