---
title: Huoneet ja PIN-koodit (Google)
summary: Ehdota huonetta Google Homelle ja vaadi PIN-koodi ennen kuin Google avaa oven.
order: 4
source: 2
contexts: device-form
related: devices/types, start/connect-google
---

## Huonevihje {#room}

**Huonevihje Googlelle** laitteen lomakkeessa ehdottaa huonetta, esimerkiksi *Keittiö*, kun Google Home lisää laitteen. Voit silti siirtää laitteen toiseen huoneeseen Google Home -sovelluksessa. Alexa ei käytä tätä: lisää laite sen sijaan ryhmään Alexa-sovelluksessa.

## PIN-koodit {#pin}

Ota **Google Homen 2FA** käyttöön ja aseta PIN-koodi, niin Google kysyy sitä ennen kuin se suorittaa komennon laitteella. Googlella ohjattavalla lukolla on oltava PIN-koodi.

- Google kysyy "What is your security code?", ja sinä sanot PIN-koodin.
- Alexa ei käytä tätä PIN-koodia. Määritä lukkojen äänikoodit Alexa-sovelluksessa.
- PIN-koodi pysyy tällä sivustolla: sitä ei lähetetä Googlelle eikä Node-REDiin. Sivusto tarkistaa sen, kun Google pyytää komentoa.
- PIN-koodissa on 4–8 numeroa. Ennen tätä sääntöä asetettu PIN-koodi toimii, kunnes vaihdat sen.
- Kun lukolle annetaan 5 väärää PIN-koodia 15 minuutissa tai tilillesi 20 päivässä, Google keskeyttää PIN-koodia tarvitsevat komennot. Omat laitteet kertoo, milloin ne toimivat taas. Uusi PIN-koodi lukolle poistaa keskeytyksen heti.
