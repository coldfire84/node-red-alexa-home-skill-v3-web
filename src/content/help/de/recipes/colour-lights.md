---
title: "Farbige Lampen: Farbe und Weißtöne"
summary: Stellen Sie eine Farbe oder einen Weißton per Name ein, bei Lampen, die das unterstützen.
order: 2
source: 1
related: recipes/lights, reference/messages
device: ColorController
---

**Gerätetyp:** Licht/Glühbirne. **Schnittstellen:** Ein/Aus, Helligkeit, Farbe, Farbtemperatur (wählen Sie die, die Ihre Lampe hat). Legen Sie für Farbtemperatur den Bereich fest, den Ihre Lampe unterstützt, in Kelvin.

## Was Sie sagen können {#say}

```say
„Alexa, stelle [[device]] auf Grün“
„Alexa, stelle [[device]] auf Warmweiß“
„Hey Google, mach [[device]] blau“
```

## Der Flow {#flow}

```flow colour-lights
```

## Importieren {#import}

1. Wählen Sie **Flow kopieren**, öffnen Sie dann in Node-RED das Hauptmenü und wählen Sie **Import**. Fügen Sie den Flow ein und wählen Sie **Import**.
2. Doppelklicken Sie auf jeden **alexa-smart-home-v3**-Node (und seinen Status-Node), wählen Sie Ihr Konto und Ihr Gerät und dann **Done**.
3. Doppelklicken Sie auf **Send to the bulb** und wählen Sie Ihren MQTT-Broker. Die Funktion sendet an das Tasmota-Topic [[topic]], gebildet aus dem Namen Ihres Geräts. Wenn Ihre Lampe ein anderes Topic verwendet, ändern Sie es in der Funktion.
4. Wählen Sie **Deploy**. Unter dem Node des Geräts sehen Sie **connected**.

## Was in Ihrem Flow ankommt {#messages}

| Sie sagen | msg.command | msg.payload |
|---|---|---|
| „stelle auf Grün“ | `SetColor` | `{ "hue": 120, "saturation": 1, "brightness": 1 }` |
| „stelle auf Warmweiß“ | `SetColorTemperature` | `2200` (Kelvin) |
| „wärmer“, „kühler“ (nur Alexa) | `DecreaseColorTemperature`, `IncreaseColorTemperature` | dasselbe wie msg.command |

Die benannten Weißtöne von Alexa: Warmweiß 2200, Sanftweiß 2700, Weiß 4000, Tageslicht 5500, Kaltweiß 7000.

```tip
Senden Sie als Status entweder die Farbe oder die Farbtemperatur, nicht beides in einer Meldung: Das eine ersetzt das andere.
```
