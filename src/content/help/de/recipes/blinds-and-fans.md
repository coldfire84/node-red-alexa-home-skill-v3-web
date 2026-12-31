---
title: Jalousien und Ventilatoren
summary: Jalousien öffnen, schließen und positionieren; Ventilatorstufen einstellen.
order: 5
source: 2
related: devices/types, reference/messages
---

**Gerätetyp:** Innenjalousie oder Außenjalousie, oder Ventilator. **Schnittstelle:** Bereich (und Ein/Aus bei einem Ventilator). Funktioniert mit Alexa und Google.

Bei Jalousien ist 0 geschlossen und 100 offen. Bei Ventilatoren und anderen Geräten reicht der Bereich von 0 bis 10: niedrig ist 1, mittel 5 und hoch 10.

## Was Sie sagen können {#say}

```say
„Alexa, öffne [[device|Lounge Blind]]“
„Alexa, stelle [[device|Lounge Blind]] auf 50“
„Hey Google, schließe [[device|Lounge Blind]]“
```

## Der Flow {#flow}

Dieser Flow ist für eine Jalousie an einem Tasmota-Rollladenaktor. Er merkt sich die Position, damit „hochfahren“ und „runterfahren“ funktionieren, und meldet die neue Position als Status.

```flow blinds
```

## Importieren {#import}

1. Wählen Sie **Flow kopieren**, öffnen Sie dann in Node-RED das Hauptmenü und wählen Sie **Import**. Fügen Sie den Flow ein und wählen Sie **Import**.
2. Doppelklicken Sie auf jeden **alexa-smart-home-v3**-Node (und seinen Status-Node), wählen Sie Ihr Konto und Ihr Gerät und dann **Done**.
3. Wählen Sie Ihren MQTT-Broker in **Send to the blind**. Die Funktion sendet an das Tasmota-Topic [[topic]], gebildet aus dem Namen Ihres Geräts. Wenn Ihre Jalousie ein anderes Topic verwendet, ändern Sie es in der Funktion.
4. Wählen Sie **Deploy**. Unter dem Node des Geräts sehen Sie **connected**.

## Was in Ihrem Flow ankommt {#messages}

| Sie sagen | msg.command | msg.payload |
|---|---|---|
| „öffne“, „schließe“, „stelle auf 50“ | `SetRangeValue` | `100`, `0`, `50` |
| „fahre hoch“, „fahre runter“ (nur Alexa) | `AdjustRangeValue` | `10` oder `-10` |

## Ventilatoren {#fans}

Bei Google kommt die Stufe eines Ventilators als Text von `"S1"` bis `"S10"` an. Direkt mit dem Status-Node verbunden, wird sie als `rangeValue` 1 bis 10 gemeldet. In einem Status, den Ihr Flow selbst erstellt, wandeln Sie sie zuerst in eine Zahl um. Wenn der Ventilator die Schnittstelle Ein/Aus hat, melden Sie einen ausgeschalteten Ventilator mit `power`, nicht mit der Stufe 0.
