---
title: Sovellus näyttää väärän tilan
summary: Kun Alexa- tai Google-sovellus näyttää valon pois päältä, vaikka se on päällä, tai vanhan lämpötilan.
order: 3
source: 1
related: state/report-state, reference/state-messages
---

Sovellukset näyttävät viimeisimmän tilan, jonka työnkulkusi raportoi. Jos tila on väärä, työnkulku ei raportoi muutosta.

1. **Onko Raportoi tila päällä** laitteessa? Katso [tilan raportointi](/help/state/report-state).
2. **Saako tilasolmu muutoksen?** Lisää debug-solmu ennen tilasolmua. Laitteessa itsessään tehdyt muutokset (sen painike, ajastin) vaativat työnkulultasi kaistan ulkopuolisen päivityksen (out-of-band).
3. **Onko viesti oikeassa muodossa?** Sen on oltava `msg.payload.state` oikeilla nimillä ja arvoilla. Katso [tilaviestit](/help/reference/state-messages). Etsi varoituksia Node-REDin debug-sivupalkista.
4. **Onko `msg.acknowledge` true?** Kun Auto Acknowledge on pois päältä, komennot saapuvat arvolla `false`, eikä niiden tilaa raportoida.
5. **Suhteelliset muutokset:** "brighter" tai "raise the temperature" ei muutu tilaksi. Raportoi sen sijaan tuloksena syntyvä arvo.
6. **Sama arvo kahdesti:** päivitys, joka on sama kuin edellinen, jätetään pois, joten toistuvat pienet muutokset voivat kadota. Raportoi tulos (`volume: 40`), älä muutosta (`volumeDelta: 5`).
