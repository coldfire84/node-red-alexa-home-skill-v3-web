---
title: Siirtyminen toisesta palvelusta
summary: Käytä tätä palvelua toisen rinnalla ja siirrä sitten laitteesi tänne.
order: 4
source: 1
related: start/how-it-works
---

Tämän palvelun solmut ja muiden vastaavien palveluiden solmut voivat toimia rinnakkain, joten voit testata ennen siirtymistä.

1. Luo tili täällä ja seuraa [Aloitus](/help/start)-ohjeita.
2. Lisää laitteesi tänne. Kun molemmat palvelut ovat käytössä, anna laitteille eri nimet, jotta Alexa tietää, kumpaa tarkoitat.
3. Tarkista työnkulkusi: tämä palvelu lähettää `msg.command` ja `msg.payload` (katso [viestit](/help/reference/messages)), vastaussolmut käyttävät `msg.acknowledge`-arvoa, ja tilasolmut odottavat `msg.payload.state`-arvoa.
4. Korvaa toisen palvelun solmut näillä ja poista sitten laitteet toisesta palvelusta ja Alexa-sovelluksesta.

Palvelut eivät jaa mitään tietoja: tarvitset täältä uuden tilin, ja laitteesi on määritettävä uudelleen.
