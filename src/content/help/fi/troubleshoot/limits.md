---
title: Olet saavuttanut rajan
summary: Tili- ja laitekohtaiset rajat ja milloin ne nollautuvat.
order: 5
source: 3
contexts: limits
related: troubleshoot/not-responding, devices/change-and-delete
---

Rajat suojaavat palvelua ja pitävät sen nopeana ja luotettavana kaikille. On hyvin epätodennäköistä, että saavutat ne päivittäisessä käytössä. Saatat saavuttaa ne testatessasi.

| Mikä | Raja |
|---|---|
| Laitteita tiliä kohden | 300, suurin määrä, jonka Alexa sallii |
| Alexan tilakyselyt (esimerkiksi kun laite on auki Alexa-sovelluksessa) | 250 laitetta kohden tunnissa |
| Googlen pyynnöt (komennot ja tila) | 1 000 tiliä kohden tunnissa |
| Alexa-taidon linkitys | 20 tiliä kohden tunnissa |

Komennot eivät kuulu Alexan tilakyselyjen rajaan. Kirjautumisella, rekisteröitymisellä ja muilla sivuilla on myös osoitekohtaiset rajat väärinkäytön estämiseksi.

## Kun saavutat rajan {#reached}

- **Alexan tilakyselyt:** Alexa-sovellus ei voi näyttää laitteen tilaa ennen kuin tunti on kulunut. Node-REDin debug-sivupalkissa näkyy varoitus. Älä jätä laitetta auki Alexa-sovellukseen pitkiksi ajoiksi.
- **Googlen pyynnöt:** Googlen pyynnöt hylätään, kunnes tunti on kulunut.
- **Linkitys:** odota tunti ennen kuin linkität uudelleen.

Rajat voivat muuttua ilman ennakkoilmoitusta.
