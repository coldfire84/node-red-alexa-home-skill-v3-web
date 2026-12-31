---
title: "Persienner og ventilatorer"
summary: Åbn, luk og indstil persienner; indstil ventilatorhastigheder.
order: 5
source: 2
related: devices/types, reference/messages
---

**Enhedstype:** Indvendig persienne eller Udvendig persienne, eller Ventilator. **Grænseflade:** Interval (og Tænd/sluk til en ventilator). Virker med Alexa og Google.

For persienner er 0 lukket og 100 åben. For ventilatorer og andre enheder går intervallet fra 0 til 10: lav er 1, middel 5 og høj 10.

## Det kan du sige {#say}

```say
"Alexa, open [[device|Lounge Blind]]"
"Alexa, set [[device|Lounge Blind]] to 50"
"Hey Google, luk [[device|Lounge Blind]]"
```

## Flowet {#flow}

Dette flow er til en persienne med Tasmota-styring (shutter). Det husker positionen, så "raise" og "lower" virker, og melder den nye position som status.

```flow blinds
```

## Importér det {#import}

1. Vælg **Kopiér flow**, åbn derefter hovedmenuen i Node-RED, og vælg **Import**. Indsæt, og vælg **Import**.
2. Dobbeltklik på hver **alexa-smart-home-v3**-node (og dens status-node), vælg din konto og din enhed, og vælg derefter **Done**.
3. Vælg din MQTT-broker i **Send to the blind**. Funktionen sender til Tasmota-topic [[topic]], som er dannet ud fra din enheds navn. Hvis din persienne bruger et andet topic, så ret det i funktionen.
4. Vælg **Deploy**. Under enhedens node ser du **connected**.

## Det, der kommer frem i dit flow {#messages}

| Du siger | msg.command | msg.payload |
|---|---|---|
| "open", "close", "set to 50" | `SetRangeValue` | `100`, `0`, `50` |
| "raise", "lower" (kun Alexa) | `AdjustRangeValue` | `10` eller `-10` |

## Ventilatorer {#fans}

Med Google kommer en ventilators hastighed som tekst fra `"S1"` til `"S10"`. Forbundet direkte til status-noden bliver den meldt som `rangeValue` 1 til 10. I status, som dit flow selv bygger, skal du først lave den om til et tal. Hvis ventilatoren har grænsefladen Tænd/sluk, så meld en slukket ventilator med `power`, ikke med hastigheden 0.
