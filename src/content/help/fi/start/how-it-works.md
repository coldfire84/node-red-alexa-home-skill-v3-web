---
title: Näin se toimii
summary: Mitä tapahtuu lauseen "Alexa, turn on the lamp" ja Node-RED-työnkulkusi välillä.
order: 1
source: 2
---

Tämä sivusto yhdistää Alexan ja Google Homen omaan Node-REDiisi. Kuvaat laitteesi täällä, linkität Alexa- tai Google-tilisi, ja Node-RED saa jokaisen komennon viestinä, johon työnkulkusi voi reagoida.

```sources
```

```diagram
voice | Sinä puhut | "Alexa, turn on the lamp"
cloud | Alexa tai Google | Lähettää komennon tälle sivustolle
server | Tämä sivusto | Välittää sen Node-REDiisi suojatun yhteyden kautta
workflow | Työnkulkusi | Vastaanottaa msg.command- ja msg.payload-arvot
light-bulb | Laitteesi | Kytkeytyy päälle, ja työnkulkusi voi sitten raportoida sen uuden tilan
```

## Mitä tarvitset {#what-you-need}

- Node-RED kotipalvelimessa, pienessä yhden piirilevyn tietokoneessa tai missä tahansa tietokoneessa, joka on aina päällä.
- Alexa-sovellus tai Google Home -sovellus puhelimessasi.
- Jotain ohjattavaa: älypistokkeita, valoja tai mitä tahansa, minkä kanssa Node-RED osaa toimia. Aloittamiseen et tarvitse lainkaan laitteita: ensimmäinen työnkulkusi vain näyttää komennon Node-REDissä.

## Vaiheet {#steps}

1. Luo tili ja vahvista se.
2. Lisää ensimmäinen laitteesi tällä sivustolla.
3. Asenna Node-RED-solmut ja kirjaudu sisään tililläsi.
4. Yhdistä Alexa tai Google Home, tai molemmat.
5. Rakenna ensimmäinen työnkulkusi ja kokeile äänikomentoa.

Jokainen vaihe vie muutaman minuutin. Voit lisätä toisen avustajan milloin tahansa myöhemmin.
