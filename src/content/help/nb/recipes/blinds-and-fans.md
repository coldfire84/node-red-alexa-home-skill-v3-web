---
title: "Persienner og vifter"
summary: Åpne, lukk og still inn persienner; still inn viftehastigheter.
order: 5
source: 2
related: devices/types, reference/messages
---

**Enhetstype:** Innvendig persienne eller Utvendig persienne, eller Vifte. **Grensesnitt:** Område (og Strøm for en vifte). Fungerer med Alexa og Google.

For persienner er 0 lukket og 100 åpen. For vifter og andre enheter går området fra 0 til 10: lav er 1, middels 5 og høy 10.

## Dette kan du si {#say}

```say
"Alexa, open [[device|Lounge Blind]]"
"Alexa, set [[device|Lounge Blind]] to 50"
"Hey Google, lukk [[device|Lounge Blind]]"
```

## Flyten {#flow}

Denne flyten er for en persienne med Tasmota-styring (shutter). Den husker posisjonen, så "raise" og "lower" fungerer, og rapporterer den nye posisjonen som status.

```flow blinds
```

## Importer den {#import}

1. Velg **Kopier flyt**, åpne deretter hovedmenyen i Node-RED og velg **Import**. Lim inn og velg **Import**.
2. Dobbeltklikk på hver **alexa-smart-home-v3**-node (og statusnoden), velg kontoen din og enheten din, og velg deretter **Done**.
3. Velg MQTT-brokeren din i **Send to the blind**. Funksjonen sender til Tasmota-topic [[topic]], laget av navnet på enheten din. Hvis persiennen bruker et annet topic, endrer du det i funksjonen.
4. Velg **Deploy**. Under noden for enheten ser du **connected**.

## Dette kommer fram i flyten din {#messages}

| Du sier | msg.command | msg.payload |
|---|---|---|
| "open", "close", "set to 50" | `SetRangeValue` | `100`, `0`, `50` |
| "raise", "lower" (bare Alexa) | `AdjustRangeValue` | `10` eller `-10` |

## Vifter {#fans}

Med Google kommer hastigheten til en vifte som tekst fra `"S1"` til `"S10"`. Koblet rett til statusnoden blir den rapportert som `rangeValue` 1 til 10. I status som flyten din bygger selv, gjør du den om til et tall først. Hvis viften har grensesnittet Strøm, rapporterer du en vifte som er av med `power`, ikke med hastigheten 0.
