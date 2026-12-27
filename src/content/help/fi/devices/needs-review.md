---
title: ”Tarkistettava”: mitä se tarkoittaa ja miten sen korjaa
summary: Ennen nykyisiä tarkistuksia tallennetut laitteet voivat vaatia muutoksen. Tällä sivulla on jokainen ongelma ja sen korjaus.
order: 3
source: 1
contexts: needs-review-chip
related: devices/naming, troubleshoot/missing-device
---

**Tarkistettava**-merkintä laitteen vieressä **Omat laitteet** -sivulla tarkoittaa, että laite on tallennettu ennen kuin sivusto alkoi tarkistaa laitteita nykyisellä tavalla. Useimmat tällaiset laitteet toimivat edelleen. Jotkin ongelmat estävät laitetta näkymästä Alexassa, kunnes korjaat ne.

Valitse merkintä, niin laitteen lomake avautuu sen ongelmaluettelon kohdalta. Voit tallentaa muita muutoksia ja korjata ongelmat, kun sinulle sopii.

## Nimi {#friendlyName}

**Vaikutus:** nimi, jossa on muita välimerkkejä kuin heittomerkkejä (esimerkiksi *Light #2*), ei välttämättä päädy Alexaan lainkaan, joten laite puuttuu Alexa-sovelluksesta.

**Korjaus:** nimeä laite uudelleen käyttäen vain kirjaimia, numeroita, välilyöntejä ja heittomerkkejä. Käytä sitten uutta nimeä Alexan kanssa ja päivitä rutiinit. Katso [laitteiden nimeäminen](/help/devices/naming).

## Kuvaus {#description}

**Vaikutus:** Alexa tarvitsee 1–128 merkin kuvauksen. Kunnes korjaat sen, Alexa saa lyhennetyn kuvauksen tai tekstin "Device controlled by Node-RED", jos kuvausta ei ole.

**Korjaus:** kirjoita lyhyt kuvaus, esimerkiksi *Lamppu sohvan vieressä*.

## Laitetyyppi {#displayCategories}

**Vaikutus:** kunnes korjaat sen, Alexalle kerrotaan, että laite on tyyppiä **Edistynyt / muu**, jota Google ei tue.

**Korjaus:** valitse luettelosta lähin tyyppi.

## Rajapinnat {#capabilities}

**Vaikutus:** rajapinta, jota sivusto ei tunne, ei tee mitään; laitteella on oltava vähintään yksi tunnettu rajapinta.

**Korjaus:** valitse luettelosta vähintään yksi rajapinta.

## Termostaatin tilat {#thermostatModes}

**Vaikutus:** kunnes termostaatilla on tila Lämmitys tai Jäähdytys, Alexalle kerrotaan, että sillä on tila Lämmitys.

**Korjaus:** valitse Lämmitys, Jäähdytys tai molemmat.

## Lämpötila-asteikko {#temperatureScale}

**Vaikutus:** kunnes asteikko on asetettu, Alexalle ja Googlelle kerrotaan, että asteikko on Celsius.

**Korjaus:** valitse Celsius tai Fahrenheit.

## Lämpötila-alue {#temperatureRange}

**Vaikutus:** Alexa ja Google hylkäävät tämän alueen ulkopuoliset asetukset, joten jos vähimmäisarvo on enimmäisarvoa suurempi, termostaatti lakkaa toimimasta.

**Korjaus:** anna vähimmäisarvo, joka on enimmäisarvoa pienempi, tai jätä molemmat tyhjiksi.

## Värilämpötila-alue {#colorTemperatureRange}

**Vaikutus:** alue kertoo Alexalle ja Googlelle, mitä valkoisen sävyjä valo pystyy näyttämään. Alexan sävyt ovat välillä 2200 (lämmin valkoinen) – 7000 (kylmä valkoinen).

**Korjaus:** anna kokonaislukuja väliltä 1000–10000 niin, että vähimmäisarvo on enimmäisarvoa pienempi.

## Tarkista, että se toimii {#check}

Kun tallennat, merkintä katoaa ja laite lähetetään uudelleen Alexalle ja Googlelle muutamassa sekunnissa.
