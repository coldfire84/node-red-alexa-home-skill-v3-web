---
title: Rom og PIN-koder (Google)
summary: Foreslå et rom for Google Home, og krev en PIN-kode før Google låser opp en dør.
order: 4
source: 2
contexts: device-form
related: devices/types, start/connect-google
---

## Romforslag {#room}

**Romforslag for Google** i enhetsskjemaet foreslår et rom, for eksempel *Kjøkken*, når Google Home legger til enheten. Du kan fortsatt flytte enheten til et annet rom i Google Home-appen. Alexa bruker det ikke: legg i stedet enheten i en gruppe i Alexa-appen.

## PIN-koder {#pin}

Slå på **Google Home-2FA** og angi en PIN-kode, så ber Google om den før en kommando utføres på enheten. En lås som du styrer med Google, må ha en PIN-kode.

- Google spør etter sikkerhetskoden din, og du sier PIN-koden.
- Alexa bruker ikke denne PIN-koden. Sett opp talekoder for låser i Alexa-appen.
- PIN-koden blir på dette nettstedet: den sendes ikke til Google eller til Node-RED. Nettstedet sjekker den når Google ber om en kommando.
- PIN-koden har 4 til 8 sifre. En PIN-kode som ble satt før denne regelen, virker til du bytter den.
- Etter 5 feil PIN-koder for en lås på 15 minutter, eller 20 på kontoen din på en dag, setter Google kommandoer som trenger PIN-koden, på pause. Mine enheter viser når de virker igjen. En ny PIN-kode for låsen opphever pausen med en gang.
