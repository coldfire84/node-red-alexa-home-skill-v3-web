---
title: Näytä tila Alexa- ja Google-sovelluksissa
summary: Anna sovellusten näyttää, onko valo päällä, ja anna anturien käynnistää Alexa-rutiineja.
order: 1
source: 2
contexts: report-state
related: state/acknowledge, reference/state-messages, troubleshoot/wrong-state
---

Tilan raportoinnin avulla Alexa- ja Google Home -sovellukset näyttävät laitteidesi tilan, esimerkiksi onko valo päällä tai kuinka lämmin huone on, ja Alexa-rutiinit voivat käynnistyä antureista. Se on valinnaista: äänikomennot toimivat ilman sitä.

## Ota Raportoi tila käyttöön {#turn-on}

1. Valitse **Omat laitteet** -sivulla laitteen kohdalla **Muokkaa**.
2. Ota kohdassa **Tilan raportointi** käyttöön **Raportoi tila** ja valitse **Tallenna**.

```warning
Kytke Raportoi tila pois päältä jokaisesta laitteesta, jonka tilaa et lähetä. Muuten Alexa kysyy tilaa, joka ei koskaan muutu, ja saattaa näyttää, että laite ei vastaa.
```

## Lähetä tila työnkulustasi {#send}

Lisää laitteelle **alexa-smart-home-v3-state**-solmu ja lähetä sille viestejä. Tapoja on kaksi, ja useimmat työnkulut käyttävät molempia:

1. **Komennon jälkeen:** kytke **alexa-smart-home-v3**-solmu suoraan tilasolmuun. Tilasolmu muuttaa komennon tilaksi puolestasi, esimerkiksi `TurnOn` muuttuu muotoon `power: "ON"`.
2. **Kun laite muuttuu itsestään** (oma painike, ajastin, toinen sovellus): lähetä uusi tila omasta function-solmustasi. Tämä on kaistan ulkopuolinen päivitys (out-of-band). Siinä ei ole `msg.command`-kenttää, joten se ei tarvitse kenttää `msg.acknowledge`:

```js
return { payload: { state: { power: msg.payload } } };
```

[Pistokeresepti](/help/recipes/plugs) näyttää molemmat. Käytä yhtä tilasolmua laitetta kohden, samalle laitteelle kuin sen komentosolmu.

## Mitä tilasolmu tekee komennoille {#limits}

- Suhteelliset muutokset ("brighter", "warmer", "raise the temperature") lisätään viimeisimpään tilaan, jonka solmu raportoi, ja pidetään sallitulla alueella. Komennoilla "warmer" ja "cooler" solmu olettaa 500 kelvinin muutoksen: jos työnkulkusi muuttaa valoa eri määrän, raportoi todellinen arvo.
- Kun Node-RED käynnistyy tai käyttöönotto käynnistää solmut uudelleen, solmu ei vielä tiedä nykyistä arvoa. Siihen asti se ei raportoi mitään kirkkaudelle ja värilämpötilalle, ja prosentille, asteikolle, äänenvoimakkuudelle ja tavoitelämpötilalle se lähettää muutoksen. Lähetä laitteen tila kerran, niin arvo asettuu.
- Google lähettää tuulettimen nopeudet muodossa `"S1"`–`"S10"`. Tilasolmu raportoi ne arvona `rangeValue` 1–10. Kun työnkulkusi muodostaa tilan itse, käytä lukua.
- Tilanteilla, kanavanvaihdoilla ja toistolla ei ole tilaa. Tilasolmu ohittaa ne.
- Googlen termostaattitila `ON` ei ole tila, jonka solmu hyväksyy: katso [termostaatit](/help/recipes/thermostats#on).
- Älä kopioi `msg.command`-arvoa omiin tilaviesteihisi.

## Milloin sovellukset päivittyvät {#when}

Valot, pistokkeet, lukot, termostaatit, tuulettimet, kaihtimet sekä (vain Alexassa) ovi-/ikkuna-anturit ja liiketunnistimet päivittyvät Alexassa ja Googlessa heti. Muut laitetyypit näyttävät tallennetun tilan, kun sovellus kysyy sitä, esimerkiksi kun avaat laitteen.

Laitteen ensimmäinen päivitys lähetetään heti. Seuraavan puolen sekunnin aikana tulevat päivitykset yhdistetään ja lähetetään yhdessä: myöhempi arvo korvaa aiemman, ja muutokset (Delta-päätteiset nimet) lasketaan yhteen. Toisto viimeisimmästä tilasta, jonka työnkulkusi lähetti, jätetään pois, paitsi muutoksissa. Palvelu jättää pois myös päivityksen, joka vastaa sen jo tallentamaa tilaa.

Kaikilla rajapinnoilla ei ole tilaa: katso [tilaviestit](/help/reference/state-messages).
