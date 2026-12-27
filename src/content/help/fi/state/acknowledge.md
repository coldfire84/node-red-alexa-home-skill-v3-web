---
title: Komentojen kuittaaminen
summary: Kerro Alexalle ja Googlelle, onnistuiko komento, sen sijaan että oletetaan sen onnistuneen.
order: 2
source: 1
related: state/report-state, reference/node-settings
---

Jokaisessa **alexa-smart-home-v3**-solmussa **Auto Acknowledge** on päällä, kun lisäät solmun. Solmu kertoo silloin Alexalle tai Googlelle heti, että komento onnistui. Se sopii lähes jokaiseen työnkulkuun.

## Tarkista ensin {#manual}

Jos haluat tarkistaa, että laite todella teki pyydetyn asian (esimerkiksi autotallin ovi), kytke **Auto Acknowledge** pois päältä ja vastaa itse:

1. Vie **alexa-smart-home-v3**-solmun viesti omien solmujesi kautta. Säilytä alkuperäinen viesti: sen piilotetut kentät (`msg._messageId`, `msg._endpointId`, `msg._confId`) yksilöivät komennon.
2. Aseta `msg.acknowledge` arvoon `true`, jos komento onnistui, tai `false`, jos ei.
3. Lähetä viesti **alexa-smart-home-v3-resp**-solmulle.

```warning
Vastauksen on saavuttava palveluun 2 sekunnin kuluessa komennosta. Jos se tulee myöhemmin, Alexa tai Google sanoo, että laite ei vastaa.
```

Kun Auto Acknowledge on pois päältä, viestien `msg.acknowledge` on `false`. Aseta se arvoon `true` myös ennen kuin viestit saapuvat tilasolmulle, muuten niiden tilaa ei raportoida.
