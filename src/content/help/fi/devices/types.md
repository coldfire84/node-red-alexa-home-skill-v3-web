---
title: Laitetyypit ja mitä kukin avustaja tukee
summary: Valitse oikea tyyppi ja rajapinnat ja katso, mitä Alexa ja Google tekevät niillä.
order: 1
source: 1
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Jokaisella laitteella on **laitetyyppi** (mikä se on) ja yksi tai useampi **rajapinta** (mitä se osaa). Tyyppi määrää kuvakkeen ja sanat, jotka avustajat ymmärtävät. Rajapinnat määräävät, mitkä komennot päätyvät työnkulkuusi.

Alexa saa kaikki rajapinnat. Google saa ne rajapinnat, joille on vastaava Googlen ominaisuus, ja vain niille laitetyypeille, joita Google tukee. Et tarvitse erillisiä laitteita Alexalle ja Googlelle.

## Laitetyypit {#types}

| Laitetyyppi | Alexa | Google | Sopii |
|---|---|---|---|
| Valo / lamppu | Kyllä | Kyllä | Lamput, polttimot, LED-nauhat |
| Älypistoke | Kyllä | Kyllä | Kaikki pistorasiaan kytketty: tuulettimet, lämmittimet, vedenkeittimet |
| Älykytkin | Kyllä | Kyllä | Seinäkytkimet ja releet |
| Tuuletin | Kyllä | Kyllä | Tuulettimet, joissa on nopeuksia |
| Sisäkaihdin, Ulkokaihdin | Kyllä | Kyllä | Kaihtimet, verhot, markiisit |
| Termostaatti / LVI | Kyllä | Kyllä | Lämmitys, ilmastointi |
| Älylukko | Kyllä | Kyllä | Ovien lukot |
| Toiminto / tilanne | Kyllä | Kyllä | Useita laitteita kerralla ("movie night") |
| Multimedia | Kyllä | Kyllä | Televisiot, mediasoittimet, vahvistimet |
| Kaiutin | Kyllä | Kyllä | Vahvistimet ja kaiuttimet |
| Ovi-/ikkuna-anturi | Kyllä | Ei | Ovet ja ikkunat |
| Liiketunnistin | Kyllä | Ei | Liiketunnistimet |
| Lämpötila-anturi | Kyllä | Ei | Huoneen tai ulkoilman lämpötila |
| Edistynyt / muu | Kyllä | Ei | Kaikki muu (vain Alexa) |

## Rajapinnat {#interfaces}

| Rajapinta | Mitä voit sanoa | Alexa | Google |
|---|---|---|---|
| Virta | "Turn on Kitchen Light" | Kyllä | Kyllä |
| Kirkkaus | "Set Lounge Light to 50%", "Dim Lounge Light" | Kyllä | Tason asettaminen |
| Väri | "Set Lounge Light to green" | Kyllä | Kyllä |
| Värilämpötila | "Set Lounge Light to warm white", "Make it cooler" | Kyllä | Sävyn asettaminen |
| Prosentti | "Set Bedroom Fan to 50%" | Kyllä | Ei |
| Asteikko | "Open Kitchen Blind", "Set the fan speed to 3" | Kyllä | Kaihtimet, tuulettimet ja termostaatit |
| Termostaatti | "Set Thermostat to 21 degrees" | Kyllä | Kyllä |
| Lukko | "Lock Front Door" | Kyllä | Kyllä, valinnaisella PIN-koodilla |
| Tilanne | "Turn on Movie Night" | Kyllä | Kyllä |
| Tulolähde | "Change the input to HDMI 1 on AV Receiver" | Kyllä | Ei välity Node-REDiin |
| Kanava | "Change channel to 101 on Lounge TV" | Kyllä | Ei välity Node-REDiin |
| Toisto | "Pause Kitchen TV" | Kyllä | Ei |
| Kaiutin | "Set the volume on AV Receiver to 50" | Kyllä | Vain äänenvoimakkuus |
| Kaiutin (perus) | "Turn up the volume on AV Receiver" | Kyllä | Ei |
| Ovi-/ikkuna-anturi | "Is Kitchen Window open?" | Kyllä | Ei |
| Liiketunnistin | Käynnistää Alexa-rutiinin | Kyllä | Ei |
| Lämpötila-anturi | "What is the temperature in the Lounge?" | Kyllä | Ei |

"Ei välity Node-REDiin": palvelu vastaanottaa nämä Googlen komennot, mutta nykyiset Node-RED-solmut (versio 0.4.68) eivät välitä niitä työnkulkuusi, vaan näyttävät sen sijaan varoituksen "Google Assistant command unsupported!". Käytä niihin Alexaa.

## Hyvä tietää {#notes}

- **Termostaatit** tarvitsevat tilan Lämmitys tai Jäähdytys (Alexa vaatii jommankumman). Google käyttää aina celsiusasteita asetetusta asteikosta riippumatta, joten käytä Celsiusta termostaatissa, jota ohjaat Googlella.
- **Asteikko** on kaihtimilla 0:sta (kiinni) 100:aan (auki) ja muilla laitteilla 0–10, jolloin matala on 1, keskitaso 5 ja korkea 10.
- **Värilämpötila** tarvitsee alueen kokonaisina kelvineinä väliltä 1000–10000. Alexan nimetyt sävyt ovat 2200:n (lämmin valkoinen) ja 7000:n (kylmä valkoinen) välillä.
- **Anturit** eivät ota vastaan komentoja. Ota **Raportoi tila** käyttöön ja lähetä niiden tila työnkulustasi.
- Alexan ominaisuudet vaihtelevat maan ja kielen mukaan. Amazon luettelee ne [rajapintaluettelossaan](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).
