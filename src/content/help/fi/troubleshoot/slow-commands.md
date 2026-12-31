---
title: Komennot ovat hitaita tai epäonnistuvat
summary: Mitä Oma tili -sivun Toiminta-osio näyttää ja mitä voit muuttaa.
order: 8
source: 2
contexts: troubleshoot
related: troubleshoot/not-responding, troubleshoot/node-disconnected, state/acknowledge
---

**Oma tili** -sivulla on **Toiminta**-osio, jossa näkyvät viimeiset 20 komentoasi ja se, mihin keskimääräisen komennon aika kuluu. Komentoihin pitäisi vastata 1 sekunnin kuluessa. Alexa lopettaa odottamisen noin 1,5 sekunnin ja Google Home 2 sekunnin jälkeen, joten hitaalla ja epäonnistuneella vastauksella on usein sama syy.

## Mihin aika kuluu {#parts}

Komento kulkee kolmen osan kautta:

- **Alexan välitys:** Alexa-taito välittää komennon tälle palvelulle. Aika on arvio, eikä Google Homessa ole välitystä.
- **Tämä palvelu:** välittää komennon Node-REDille ja lähettää vastauksen takaisin.
- **Node-REDisi ja laite:** siitä, kun komento lähtee tästä palvelusta, työnkulkusi vastaukseen. Internetyhteytesi, työnkulkusi ja laite kuuluvat kaikki tähän osaan.

## Kun suurin osa ajasta kuluu Node-REDissä {#node-red}

Tämä on tavallisin tapaus.

1. **Auto Acknowledge:** kun se on päällä, solmu vastaa heti, kun komento saapuu. Kun se on pois päältä, vastaus odottaa työnkulkuasi. Katso [Komentojen kuittaaminen](/help/state/acknowledge).
2. **Hitaat vaiheet työnkulussa:** työnkulku, joka odottaa laitetta tai kutsuu toista palvelua ennen vastaamista, lisää sen ajan jokaiseen komentoon. Vastaa ensin ja tee hidas osa sen jälkeen.
3. **Yhteys:** Node-RED ruuhkaisessa tai epävakaassa yhteydessä tai tietokoneella, joka menee lepotilaan, vastaa myöhässä. Tavallinen esimerkki on Raspberry Pi Wi-Fi-verkossa virransäästö päällä.

## Tulokset luettelossa {#results}

- **Ei vastausta ajoissa:** solmu ei vastannut ennen kuin Alexa tai Google Home lopetti odottamisen. Tarkista, että solmussa lukee connected ja että työnkulkusi vastaa.
- **Vastasi liian myöhään:** vastaus tuli sen jälkeen, kun Alexa oli lopettanut odottamisen. Alexa oli jo sanonut, että laite ei vastaa.
- **Node-RED ei verkossa:** Node-RED ei ollut yhteydessä, kun komento saapui, joten palvelu vastasi heti. Katso [Solmu näyttää tilan disconnected](/help/troubleshoot/node-disconnected).
- **Millään bridgellä ei ole tätä laitetta:** Node-RED on verkossa, mutta millään bridgelläsi ei ole solmua tälle laitteelle, joten palvelu vastasi heti. Lisää sille solmu Node-REDissä tai poista laite Omat laitteet -sivulla.
- **Node-RED ei vastaa:** useaan peräkkäiseen komentoon ei tullut vastausta, joten palvelu vastaa heti muutaman minuutin ajan. Se yrittää uudelleen kerran minuutissa.
- **Laitetta ei löydy:** Alexa tai Google Home kysyi laitetta, joka ei ole enää Omat laitteet -sivulla. Palvelu kertoo niille, että laite on poistettu. Jos Alexa näyttää sen yhä, pyydä Alexaa etsimään laitteita.
- **Node-RED-virhe:** työnkulkusi vastasi, että komento epäonnistui.

## Kuinka kauan tietoja säilytetään {#history}

Päivittäisiä määriä säilytetään 30 päivää. Viimeiset 20 komentoa pidetään vain muistissa, ja ne tyhjennetään, kun palvelu käynnistyy uudelleen. Katso [tietosuojakäytäntö](/privacy#account-history).
