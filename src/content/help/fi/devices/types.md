---
title: Laitetyypit ja mitä kukin avustaja tukee
summary: Valitse oikea tyyppi ja rajapinnat ja katso, mitä Alexa ja Google tekevät niillä.
order: 1
source: 6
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
| Ovi-/ikkuna-anturi | Kyllä | Kyllä | Ovet ja ikkunat |
| Liiketunnistin | Kyllä | Ei | Liiketunnistimet |
| Lämpötila-/kosteusanturi | Kyllä | Ei | Huoneen tai ulkoilman lämpötila ja kosteus |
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
| Tulolähde | "Change the input to HDMI 1 on AV Receiver" | Kyllä | Kyllä |
| Kanava | "Change channel to 101 on Lounge TV" | Kyllä | Numerolla |
| Toisto | "Pause Kitchen TV" | Kyllä | Tauko, jatka, pysäytä, seuraava, edellinen |
| Kaiutin | "Set the volume on AV Receiver to 50" | Kyllä | Äänenvoimakkuus ja mykistys |
| Kaiutin (perus) | "Turn up the volume on AV Receiver" | Kyllä | Ei |
| Ovi-/ikkuna-anturi | "Is Kitchen Window open?" | Kyllä | Kyllä |
| Liiketunnistin | Käynnistää Alexa-rutiinin | Kyllä | Ei |
| Lämpötila-anturi | "What is the temperature in the Lounge?" | Kyllä | Ei |
| Kosteusanturi | Näytetään laitteen yhteydessä; Alexa ei luettele sille äänipyyntöjä | Kyllä | Vain termostaatit |

Node-RED-solmujen versio 0.5.0 välittää kaikki tämän taulukon komennot työnkulkuusi, lähetti ne kumpi avustaja tahansa. Katso [viesteistä rajapinnoittain](/help/reference/messages), mitä saapuu. Tulolähteiden nimet ovat kohdassa [Televisiot ja vahvistimet](/help/recipes/locks-scenes-media#inputs).

## Hyvä tietää {#notes}

- **Termostaatit** käyttävät yhtä tavoitelämpötilaa. Termostaatteja, joissa on erilliset tavoitelämpötilat lämmitykselle ja jäähdytykselle, ei tueta. Ne tarvitsevat tilan Lämmitys tai Jäähdytys (Alexa vaatii jommankumman). Lämpötilat tulevat flowhusi laitteen omalla asteikolla sekä Alexalta että Googlelta. Fahrenheit-termostaatti, jota käytät Googlen kanssa, tarvitsee Node-RED-solmujen version 0.6.0.
- **Asteikko** on kaihtimilla 0:sta (kiinni) 100:aan (auki) ja muilla laitteilla 0–10, jolloin matala on 1, keskitaso 5 ja korkea 10.
- **Näytä verhona Google Homessa** (Sisäkaihdin) lähettää kaihtimen Googlelle verhona, joka ottaa vastaan samat komennot. Alexa saa edelleen kaihtimen.
- **Värilämpötila** tarvitsee alueen kokonaisina kelvineinä väliltä 1000–10000. Alexan nimetyt sävyt ovat 2200:n (lämmin valkoinen) ja 7000:n (kylmä valkoinen) välillä.
- **Kaiutin (perus)** -rajapinnalle ei voi asettaa äänenvoimakkuutta. Alexa nostaa tai laskee sitä askelin.
- **Anturit** eivät ota vastaan komentoja. Ota **Raportoi tila** käyttöön ja lähetä niiden tila työnkulustasi.
- **Kosteus** voidaan lisätä lämpötila-anturiin tai termostaattiin. Se vaatii Node-RED-solmujen version 0.6.0, joka lähettää arvon `humidity` palvelulle.
- Alexan ominaisuudet vaihtelevat maan ja kielen mukaan. Amazon luettelee ne [rajapintaluettelossaan](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).

## Nimet Alexan ja Googlen dokumentaatiossa {#names}

Amazonilla ja Googlella on kummallakin oma nimensä jokaiselle rajapinnalle. Näillä nimillä löydät ne [Alexan](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html) ja [Googlen](https://developers.home.google.com/cloud-to-cloud/traits) kehittäjädokumentaatiosta.

| Rajapinta | Alexan rajapinta | Googlen ominaisuus |
|---|---|---|
| Virta | `Alexa.PowerController` | `OnOff` |
| Kirkkaus | `Alexa.BrightnessController` | `Brightness` |
| Väri | `Alexa.ColorController` | `ColorSetting` |
| Värilämpötila | `Alexa.ColorTemperatureController` | `ColorSetting` |
| Prosentti | `Alexa.PercentageController` | ei ole |
| Asteikko | `Alexa.RangeController` | `OpenClose` (kaihtimet), `FanSpeed` (tuulettimet ja termostaatit) |
| Termostaatti | `Alexa.ThermostatController`, yksi asetusarvo | `TemperatureSetting` |
| Lukko | `Alexa.LockController` | `LockUnlock` |
| Tilanne | `Alexa.SceneController` | `Scene` |
| Tulolähde | `Alexa.InputController` | `InputSelector` |
| Kanava | `Alexa.ChannelController` | `Channel` |
| Toisto | `Alexa.PlaybackController` | `TransportControl`, `MediaState` |
| Kaiutin | `Alexa.Speaker` | `Volume` |
| Kaiutin (perus) | `Alexa.StepSpeaker` | ei ole |
| Ovi-/ikkuna-anturi | `Alexa.ContactSensor` | `OpenClose` |
| Liiketunnistin | `Alexa.MotionSensor` | ei ole |
| Lämpötila-anturi | `Alexa.TemperatureSensor` | ei ole |
| Kosteusanturi | `Alexa.HumiditySensor` | `TemperatureSetting` (huoneen kosteus, termostaatit) |
