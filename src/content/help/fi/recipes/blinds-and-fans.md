---
title: "Kaihtimet ja tuulettimet"
summary: Avaa, sulje ja säädä kaihtimia; aseta tuulettimen nopeus.
order: 5
source: 2
related: devices/types, reference/messages
---

**Laitetyyppi:** Sisäkaihdin tai Ulkokaihdin tai Tuuletin. **Rajapinta:** Asteikko (ja tuulettimelle Virta). Toimii Alexan ja Googlen kanssa.

Kaihtimilla 0 on kiinni ja 100 auki. Tuulettimilla ja muilla laitteilla asteikko on 0–10: matala on 1, keskitaso 5 ja korkea 10.

## Mitä voit sanoa {#say}

```say
"Alexa, open [[device|Lounge Blind]]"
"Alexa, set [[device|Lounge Blind]] to 50"
"Hey Google, close [[device|Lounge Blind]]"
```

## Työnkulku {#flow}

Tämä työnkulku on Tasmota-kaihdinohjaimella toimivalle kaihtimelle. Se muistaa asennon, joten "raise" ja "lower" toimivat, ja raportoi uuden asennon tilana.

```flow blinds
```

## Tuo se {#import}

1. Valitse **Kopioi työnkulku**, avaa sitten Node-REDissä päävalikko ja valitse **Import**. Liitä työnkulku ja valitse **Import**.
2. Kaksoisnapsauta kutakin **alexa-smart-home-v3**-solmua (ja sen tilasolmua), valitse tilisi ja laitteesi ja valitse sitten **Done**.
3. Valitse MQTT-välittäjäsi solmussa **Send to the blind**. Funktio lähettää Tasmota-topiciin [[topic]], joka on muodostettu laitteesi nimestä. Jos kaihtimesi käyttää toista topicia, vaihda se funktioon.
4. Valitse **Deploy**. Laitteen solmun alla näkyy **connected**.

## Mitä työnkulkuusi saapuu {#messages}

| Sanot | msg.command | msg.payload |
|---|---|---|
| "open", "close", "set to 50" | `SetRangeValue` | `100`, `0`, `50` |
| "raise", "lower" (vain Alexa) | `AdjustRangeValue` | `10` tai `-10` |

## Tuulettimet {#fans}

Googlen kanssa tuulettimen nopeus saapuu tekstinä `"S1"`–`"S10"`. Kun se on kytketty suoraan tilasolmuun, se raportoidaan arvona `rangeValue` 1–10. Kun työnkulkusi muodostaa tilan itse, muuta se ensin luvuksi. Jos tuulettimella on Virta-rajapinta, raportoi sammutettu tuuletin arvolla `power`, älä nopeudella 0.
