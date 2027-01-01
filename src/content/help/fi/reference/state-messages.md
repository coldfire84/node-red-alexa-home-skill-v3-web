---
title: Tilaviestit
summary: Tilasolmun hyväksymät tilojen nimet ja arvot sekä rajapinnat, jotka näyttävät tilan.
order: 2
source: 4
related: state/report-state, troubleshoot/wrong-state
---

Lähetä tila **alexa-smart-home-v3-state**-solmulle muodossa `msg.payload.state`, jossa on yksi tai useampi seuraavista nimistä:

| Nimi | Arvo |
|---|---|
| `power` | `"ON"` tai `"OFF"` |
| `brightness` | kokonaisluku 0–100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | 0–360, 0–1, 0–1 (lähetä kaikki kolme) |
| `colorTemperature` | kelvineinä, kokonaisluku 1000–10000 |
| `percentage`, `percentageDelta` | kokonaisluku 0–100, muutos -100…100 |
| `rangeValue`, `rangeValueDelta` | luku |
| `temperature` | luku laitteen asteikolla |
| `humidity` | luku 0–100, suhteellinen kosteus (laitteet, joilla on Kosteus-rajapinta) |
| `thermostatSetPoint`, `targetSetpointDelta` | -100…100, luku |
| `thermostatMode` | `AUTO`, `COOL`, `ECO`, `EM_HEAT`, `HEAT` tai `OFF`, jokin laitteen tiloista |
| `lock` | `"LOCKED"` tai `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` tai `"NOT_DETECTED"` |
| `input` | tulolähde, esimerkiksi `HDMI1` |
| `volume`, `volumeDelta`, `mute` | kokonaisluku 0–100, muutos -100…100, `"ON"` tai `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } } }
```

Työnkulkusi muodostama viesti, jossa ei ole `msg.command`-kenttää, ei tarvitse kenttää `msg.acknowledge`: tilasolmu pitää sitä kuitattuna. Tilasolmu käyttää vain kenttää `msg.payload` sekä kenttiä `msg.command` ja `msg.acknowledge`, kun viesti tulee komentosolmulta. Se ohittaa kentän `msg.topic`.

Tilasolmu tarkistaa jokaisen arvon ennen kuin lähettää sen. Näiden sääntöjen ulkopuolista arvoa ei lähetetä, ja solmu varoittaa kertoen, mitä pitää korjata, esimerkiksi `brightness must be a whole number from 0 to 100; got 500`. Myöskään nimeä, joka ei ole luettelossa, ei lähetetä. `thermostatMode` `ON` hylätään: raportoi sen sijaan tila, jossa termostaatti on.

Delta-päätteiset nimet muuttavat tallennettua arvoa, joten palvelu tarvitsee ensin arvon.

`percentage` on Prosentti-rajapinta, esimerkiksi tuulettimen nopeus. Se ei ole kosteus: lähetä sitä varten `humidity`. `humidity` vaatii Node-RED-solmujen version 0.6.0.

## Rajapinnat, jotka näyttävät tilan {#support}

| Rajapinta | Alexa-sovellus | Google Home |
|---|---|---|
| Virta, Kirkkaus, Väri, Värilämpötila, Lukko, Asteikko, Termostaatti, Ovi-/ikkuna-anturi | Kyllä | Kyllä |
| Prosentti, Liiketunnistin, Lämpötila-anturi | Kyllä | Ei |
| Kosteusanturi | Kyllä | Vain termostaatit |
| Tulolähde, Kaiutin | Ei | Kyllä |
| Kanava, Toisto, Tilanne, Kaiutin (perus) | Ei | Ei |

Asteikon tila välittyy Googlelle vain kaihtimille, tuulettimille ja termostaateille. Termostaatille Google näyttää myös huoneen lämpötilan, jos lähetät arvon `temperature`, ja myös kosteuden, jos lähetät lisäksi arvon `humidity`.
