---
title: "Termostaatit: lämpötila ja tila"
summary: Aseta tavoitelämpötila ja tila ja näytä huoneen lämpötila.
order: 4
source: 4
related: devices/types, state/report-state, reference/state-messages
---

**Laitetyyppi:** Termostaatti / LVI. **Rajapinta:** Termostaatti. Uudessa laitteessa Lämpötila-anturi valitaan sen mukana, jotta huoneen lämpötila raportoidaan; poista valinta, jos termostaatissasi ei ole anturia. Lisää Kosteus, jos haluat raportoida myös kosteuden; Google näyttää molemmat. Valitse lämmityksesi tilat; Lämmitys tai Jäähdytys vaaditaan. Ota käyttöön **Raportoi tila**. Termostaatilla on yksi tavoitelämpötila: termostaatteja, joissa on erilliset tavoitelämpötilat lämmitykselle ja jäähdytykselle, ei tueta.

Google näyttää kosteuden vain silloin, kun termostaatti raportoi tilansa, tavoitelämpötilansa ja huoneen lämpötilan.

```warning
Googlen kanssa käytettävä Fahrenheit-termostaatti vaatii Node-RED-solmujen version 0.6.0, joka merkitsee Googlen komentoihin laitteen asteikon.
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

Lämpötilat saapuvat laitteen omalla asteikolla, sekä Alexalta että Googlelta, ja `msg.temperatureScale` on `CELSIUS` tai `FAHRENHEIT`. Palvelu muuntaa toisella asteikolla tehdyn pyynnön lähimpään puoleen celsiusasteeseen tai kokonaiseen fahrenheitasteeseen. Laitteelle asetetun alueen ulkopuolinen lämpötila hylätään ennen kuin se saapuu työnkulkuusi. Myös muutos tarkistetaan, kun palvelu tietää tavoitelämpötilan, joten raportoi se työnkulustasi.

## Tila Päällä {#on}

Päällä on Googlen tila. Kun Google laittaa termostaatin päälle, työnkulkusi saa komennon `SetThermostatMode` arvolla `ON`. Google tarkoittaa sillä "palaa tilaan, joka oli käytössä ennen sammuttamista". Tilasolmu ei hyväksy arvoa `ON` kentässä `thermostatMode`, joten älä raportoi sitä. Palauta lämmitys viimeisimpään tilaansa ja raportoi se tila, esimerkiksi `HEAT`. Yllä oleva työnkulku tekee näin.
