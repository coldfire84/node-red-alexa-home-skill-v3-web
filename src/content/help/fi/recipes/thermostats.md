---
title: "Termostaatit: lämpötila ja tila"
summary: Aseta tavoitelämpötila ja tila ja näytä huoneen lämpötila.
order: 4
source: 1
related: devices/types, state/report-state, reference/state-messages
---

**Laitetyyppi:** Termostaatti / LVI. **Rajapinta:** Termostaatti (lisää Lämpötila-anturi, jos haluat raportoida huoneen lämpötilan). Valitse lämmityksesi tilat; Lämmitys tai Jäähdytys vaaditaan. Ota käyttöön **Raportoi tila**.

```warning
Google käyttää aina celsiusasteita riippumatta siitä, mikä asteikko laitteelle on asetettu. Käytä Celsiusta termostaatissa, jota ohjaat Googlella.
```

## Mitä voit sanoa {#say}

```say
"Alexa, set [[device|Hall Thermostat]] to 21 degrees"
"Alexa, raise the temperature on [[device|Hall Thermostat]]"
"Hey Google, set [[device|Hall Thermostat]] to heat"
```

## Työnkulku {#flow}

Funktio muistaa tavoitelämpötilan ja tilan, raportoi ne tilana ja välittää ne debug-solmulle: korvaa se lämmityksesi solmuilla. Alarivi raportoi huoneen lämpötilan Tasmota-anturista.

```flow thermostats
```

## Tuo se {#import}

1. Valitse **Kopioi työnkulku**, avaa sitten Node-REDissä päävalikko ja valitse **Import**. Liitä työnkulku ja valitse **Import**.
2. Kaksoisnapsauta kutakin **alexa-smart-home-v3**-solmua (ja sen tilasolmua), valitse tilisi ja laitteesi ja valitse sitten **Done**.
3. Valitse MQTT-välittäjäsi solmussa **tele/hall-sensor/SENSOR** ja vaihda se anturisi topiciksi.
4. Valitse **Deploy**. Laitteen solmun alla näkyy **connected**.

## Mitä työnkulkuusi saapuu {#messages}

| Sanot | msg.command | msg.payload |
|---|---|---|
| "set to 21 degrees" | `SetTargetTemperature` | `21` |
| "raise the temperature" (vain Alexa) | `AdjustTargetTemperature` | `1` tai `-1` |
| "set to heat" | `SetThermostatMode` | `HEAT`, `COOL`, `AUTO`, `ECO`, `OFF` tai `ON` (vain Google) |

Alexan komennoissa on myös `msg.temperatureScale` (`CELSIUS` tai `FAHRENHEIT`). Laitteelle asetetun alueen ulkopuolinen lämpötila hylätään ennen kuin se saapuu työnkulkuusi; suhteellisia muutoksia ei tarkisteta, joten pidä funktiossa huolta lämmityksesi rajoista.
