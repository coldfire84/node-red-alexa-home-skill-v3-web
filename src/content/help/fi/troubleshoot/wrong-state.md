---
title: Sovellus näyttää väärän tilan
summary: Kun Alexa- tai Google-sovellus näyttää valon pois päältä, vaikka se on päällä, tai vanhan lämpötilan.
order: 3
source: 3
related: state/report-state, reference/state-messages
---

Sovellukset näyttävät viimeisimmän tilan, jonka työnkulkusi raportoi. Jos tila on väärä, työnkulku ei raportoi muutosta.

1. **Onko Raportoi tila päällä** laitteessa? Katso [tilan raportointi](/help/state/report-state).
2. **Saako tilasolmu muutoksen?** Lisää debug-solmu ennen tilasolmua. Laitteessa itsessään tehdyt muutokset (sen painike, ajastin) vaativat työnkulultasi kaistan ulkopuolisen päivityksen (out-of-band).
3. **Onko viesti oikeassa muodossa?** Sen on oltava `msg.payload.state` oikeilla nimillä ja arvoilla. Katso [tilaviestit](/help/reference/state-messages). Etsi varoituksia Node-REDin debug-sivupalkista: tilasolmu kertoo, mitä pitää korjata, esimerkiksi `brightness must be a whole number from 0 to 100; got 500`.
4. **Onko `msg.acknowledge` true?** Kun Auto Acknowledge on pois päältä, komennot saapuvat arvolla `false`, eikä niiden tilaa raportoida.
5. **Suhteelliset muutokset:** komennoilla "brighter" tai "raise the temperature" tilasolmu lisää muutoksen viimeisimpään tilaan, jonka se raportoi. Node-RED-solmujen versio 0.6.0 säilyttää tämän tilan käyttöönoton yhteydessä, ja Node-REDin käynnistyttyä se käyttää viimeisintä palvelun tiedossa olevaa tilaa, kun se on saanut laiteluettelon. Vanhemmat versiot eivät tiedä tilaa käynnistyksen tai käyttöönoton jälkeen. Lähetä laitteen todellinen tila työnkulustasi kerran ja aina, kun laitetta on muutettu laitteessa itsessään.
6. **Sama arvo kahdesti:** toisto viimeisimmästä tilasta, jonka työnkulkusi lähetti, jätetään pois, ja puolen sekunnin sisällä toisistaan tulevat päivitykset yhdistetään. Raportoi mahdollisuuksien mukaan tulos (`volume: 40`) muutoksen (`volumeDelta: 5`) sijaan, jotta sovellus näyttää todellisen arvon.
