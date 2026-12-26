---
title: Näytä tila Alexa- ja Google-sovelluksissa
summary: Anna sovellusten näyttää, onko valo päällä, ja anna anturien käynnistää Alexa-rutiineja.
order: 1
source: 1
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
2. **Kun laite muuttuu itsestään** (oma painike, ajastin, toinen sovellus): lähetä uusi tila omasta function-solmustasi. Tämä on kaistan ulkopuolinen päivitys (out-of-band):

```js
return { payload: { state: { power: msg.payload } }, acknowledge: true };
```

[Pistokeresepti](/help/recipes/plugs) näyttää molemmat. Käytä yhtä tilasolmua laitetta kohden, samalle laitteelle kuin sen komentosolmu.

## Mitä tilasolmu ei osaa muuntaa {#limits}

- Suhteellisia muutoksia ("brighter", "warmer", "raise the temperature") ei muuteta tilaksi: laske uusi arvo työnkulussasi ja lähetä se.
- Tilanteilla, kanavanvaihdoilla ja toistolla ei ole tilaa: älä kytke niitä tilasolmuun.
- Google lähettää tuulettimen nopeudet muodossa `"S1"`–`"S10"`: muuta ne ensin luvuiksi.
- Älä kopioi `msg.command`-arvoa omiin tilaviesteihisi.

## Milloin sovellukset päivittyvät {#when}

Valot, pistokkeet, lukot, termostaatit, tuulettimet, kaihtimet sekä (vain Alexassa) ovi-/ikkuna-anturit ja liiketunnistimet päivittyvät Alexassa ja Googlessa heti. Muut laitetyypit näyttävät tallennetun tilan, kun sovellus kysyy sitä, esimerkiksi kun avaat laitteen. Päivitys, joka on sama kuin edellinen, jätetään pois, ja noin sekunnin sisällä toisistaan lähetetyt päivitykset voidaan yhdistää.

Kaikilla rajapinnoilla ei ole tilaa: katso [tilaviestit](/help/reference/state-messages).
