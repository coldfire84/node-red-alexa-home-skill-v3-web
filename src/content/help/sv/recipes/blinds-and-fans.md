---
title: "Persienner och fläktar"
summary: Öppna, stäng och ställ in läget för persienner; ställ in fläkthastigheter.
order: 5
source: 2
related: devices/types, reference/messages
---

**Enhetstyp:** Invändig persienn eller Utvändig persienn, eller Fläkt. **Gränssnitt:** Intervall (och Ström för en fläkt). Fungerar med Alexa och Google.

För persienner är 0 stängd och 100 öppen. För fläktar och andra enheter går intervallet från 0 till 10: låg är 1, medel 5 och hög 10.

## Det du kan säga {#say}

```say
"Alexa, open [[device|Lounge Blind]]"
"Alexa, set [[device|Lounge Blind]] to 50"
"Hey Google, stäng [[device|Lounge Blind]]"
```

## Flödet {#flow}

Det här flödet är för en persienn med Tasmota-styrning (shutter). Det håller reda på läget, så att "raise" och "lower" fungerar, och rapporterar det nya läget som status.

```flow blinds
```

## Importera det {#import}

1. Välj **Kopiera flöde**, öppna sedan huvudmenyn i Node-RED och välj **Import**. Klistra in och välj **Import**.
2. Dubbelklicka på varje **alexa-smart-home-v3**-nod (och dess statusnod), välj ditt konto och din enhet och välj sedan **Done**.
3. Välj din MQTT-broker i **Send to the blind**. Funktionen skickar till Tasmota-topicet [[topic]], som bildas av enhetens namn. Om din persienn använder ett annat topic, ändra det i funktionen.
4. Välj **Deploy**. Under enhetens nod ser du **connected**.

## Det som kommer fram i ditt flöde {#messages}

| Du säger | msg.command | msg.payload |
|---|---|---|
| "open", "close", "set to 50" | `SetRangeValue` | `100`, `0`, `50` |
| "raise", "lower" (endast Alexa) | `AdjustRangeValue` | `10` eller `-10` |

## Fläktar {#fans}

Med Google kommer en fläkts hastighet som text från `"S1"` till `"S10"`. Kopplad direkt till statusnoden rapporteras den som `rangeValue` 1 till 10. I status som ditt flöde bygger själv gör du först om den till ett tal. Om fläkten har gränssnittet Ström, rapportera en avstängd fläkt med `power`, inte med hastigheten 0.
