---
title: "Valot: päälle, pois ja kirkkaus"
summary: Sytytä ja sammuta valo, säädä sen kirkkautta ja näytä sen tila Alexa- ja Google-sovelluksissa.
order: 1
source: 4
related: recipes/colour-lights, state/report-state, devices/types
device: BrightnessController
---

**Laitetyyppi:** Valo / lamppu. **Rajapinnat:** Virta, Kirkkaus. Toimii Alexan ja Googlen kanssa. Ota laitteelle käyttöön **Raportoi tila**.

## Mitä voit sanoa {#say}

```say
"Alexa, turn on [[device]]"
"Hey Google, set [[device]] to 40 percent"
"Alexa, dim [[device]]"
```

## Työnkulku {#flow}

Funktio muuttaa jokaisen komennon viestiksi Tasmota-laiteohjelmistoa käyttävälle valolle ja lähettää sen MQTT:n kautta. Muunlaista valoa varten muuta funktiota tai korvaa se ja MQTT-solmu valosi omilla solmuilla.

```flow lights
```

## Tuo se {#import}

1. Valitse **Kopioi työnkulku**, avaa sitten Node-REDissä päävalikko ja valitse **Import**. Liitä työnkulku ja valitse **Import**.
2. Kaksoisnapsauta kutakin **alexa-smart-home-v3**-solmua (ja sen tilasolmua), valitse tilisi ja laitteesi ja valitse sitten **Done**.
3. Kaksoisnapsauta solmua **Send to the light** ja valitse MQTT-välittäjäsi. Funktio lähettää Tasmota-topiciin [[topic]], joka on muodostettu laitteesi nimestä. Jos valosi käyttää toista topicia, vaihda se funktioon.
4. Valitse **Deploy**. Laitteen solmun alla näkyy **connected**.

## Mitä työnkulkuusi saapuu {#messages}

| Sanot | msg.command | msg.payload |
|---|---|---|
| "turn on" | `TurnOn` | `"ON"` |
| "turn off" | `TurnOff` | `"OFF"` |
| "set to 40 percent" | `SetBrightness` | `40` |
| "brighter", "dim" (vain Alexa) | `AdjustBrightness` | `25` tai `-25` |

Jokaisessa viestissä on myös `msg.name` (laitteen nimi) ja `msg.acknowledge`. Katso [viestit rajapinnoittain](/help/reference/messages).

## Valon tilan näyttäminen {#state}

Työnkulku lähettää jokaisen komennon myös tilasolmulle, joten Alexa- ja Google-sovellukset näyttävät valon päällä tai pois päältä ja asettamallasi kirkkaudella. Komennoilla "brighter" ja "dim" tilasolmu lisää muutoksen viimeksi raportoimaansa kirkkauteen. Node-RED-solmujen versiolla 0.6.0 se säilyttää tämän kirkkauden käyttöönoton yhteydessä, ja Node-REDin käynnistyttyä se käyttää viimeisintä palvelun tiedossa olevaa kirkkautta, kun se on saanut laiteluettelon. Raportoi valon todellinen kirkkaus työnkulustasi, kun voit (katso [tilan raportointi](/help/state/report-state)).
