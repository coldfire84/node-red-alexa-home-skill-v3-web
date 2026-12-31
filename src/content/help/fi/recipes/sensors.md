---
title: "Anturit: lämpötila, liike ja ovet"
summary: Lähetä anturien lukemat Alexalle, jotta voit kysyä niitä tai käynnistää Alexa-rutiineja.
order: 6
source: 2
related: state/report-state, reference/state-messages
---

**Laitetyypit:** Lämpötila-anturi, Liiketunnistin, Ovi-/ikkuna-anturi, kullakin samanniminen rajapinta. Ota kullekin käyttöön **Raportoi tila**. Google ei saa näitä antureita.

Anturit eivät ota vastaan komentoja: työnkulkusi lähettää niiden lukemat tilasolmulle.

## Mitä voit sanoa {#say}

```say
"Alexa, what is the temperature in the lounge?"
"Alexa, is Back Door open?"
```

Liiketunnistin tai ovi-/ikkuna-anturi voi myös käynnistää Alexa-rutiinin: luo Alexa-sovelluksessa rutiini ja valitse anturi kohdasta **Smart Home**, kun määrität, mikä sen käynnistää.

## Työnkulku {#flow}

Kolme riviä, yksi kullekin anturille. Kukin kuuntelee Tasmota-topicia ja lähettää lukeman kyseisen anturin tilasolmulle. Valitse kuhunkin tilasolmuun eri laite.

```flow sensors
```

## Mitä lähettää {#state}

| Anturi | Lähetettävä tila |
|---|---|
| Lämpötila | `{ "temperature": 21.5 }` laitteen asteikolla |
| Liike | `{ "motion": "DETECTED" }` tai `"NOT_DETECTED"` |
| Ovi/ikkuna | `{ "contact": "DETECTED" }` (auki) tai `"NOT_DETECTED"` (kiinni) |

Amazon vaatii vähintään 30 sekuntia liiketunnistimen tilojen `DETECTED` ja `NOT_DETECTED` väliin (katso [Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html)). Monet tunnistimet odottavat niin kauan itsestään. Jos omasi palautuu nopeammin, viivästä `NOT_DETECTED`-viestiä työnkulussasi, esimerkiksi trigger-solmulla.

Useimmissa automaatioissa Node-RED itse on nopeampi ja luotettavampi kuin Alexa-rutiini: käytä Alexaa, kun haluat sen puhuvan tai ohjaavan laitteita, jotka vain Alexa tuntee.
