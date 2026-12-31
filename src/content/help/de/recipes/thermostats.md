---
title: "Thermostate: Temperatur und Modus"
summary: Stellen Sie eine Zieltemperatur und einen Modus ein, und zeigen Sie die Raumtemperatur an.
order: 4
source: 2
related: devices/types, state/report-state, reference/state-messages
---

**Gerätetyp:** Thermostat/Klimaanlage. **Schnittstelle:** Thermostat (fügen Sie Temperatursensor hinzu, um die Raumtemperatur zu melden). Wählen Sie die Modi, die Ihre Heizung hat; Heizen oder Kühlen ist Pflicht. Schalten Sie **Status melden** ein. Ein Thermostat hat eine Zieltemperatur: Thermostate mit getrennten Zielwerten für Heizen und Kühlen werden nicht unterstützt.

```warning
Google verwendet immer Grad Celsius, egal auf welche Skala das Gerät eingestellt ist. Verwenden Sie Celsius für ein Thermostat, das Sie mit Google steuern.
```

## Was Sie sagen können {#say}

```say
„Alexa, stelle [[device|Hall Thermostat]] auf 21 Grad“
„Alexa, erhöhe die Temperatur von [[device|Hall Thermostat]]“
„Hey Google, stelle [[device|Hall Thermostat]] auf Heizen“
```

## Der Flow {#flow}

Die Funktion merkt sich die Zieltemperatur und den Modus, meldet beides als Status und gibt es an den Debug-Node weiter: Ersetzen Sie diesen durch die Nodes für Ihre Heizung. Die untere Reihe meldet die Raumtemperatur eines Tasmota-Sensors.

```flow thermostats
```

## Importieren {#import}

1. Wählen Sie **Flow kopieren**, öffnen Sie dann in Node-RED das Hauptmenü und wählen Sie **Import**. Fügen Sie den Flow ein und wählen Sie **Import**.
2. Doppelklicken Sie auf jeden **alexa-smart-home-v3**-Node (und seinen Status-Node), wählen Sie Ihr Konto und Ihr Gerät und dann **Done**.
3. Wählen Sie Ihren MQTT-Broker in **tele/hall-sensor/SENSOR** und ändern Sie das Topic auf das Ihres Sensors.
4. Wählen Sie **Deploy**. Unter dem Node des Geräts sehen Sie **connected**.

## Was in Ihrem Flow ankommt {#messages}

| Sie sagen | msg.command | msg.payload |
|---|---|---|
| „stelle auf 21 Grad“ | `SetTargetTemperature` | `21` |
| „erhöhe die Temperatur“ (nur Alexa) | `AdjustTargetTemperature` | `1` oder `-1` |
| „stelle auf Heizen“ | `SetThermostatMode` | `HEAT`, `COOL`, `AUTO`, `ECO`, `OFF` oder `ON` (nur Google) |

Temperaturbefehle enthalten außerdem `msg.temperatureScale`: `CELSIUS` oder `FAHRENHEIT` von Alexa, immer `CELSIUS` von Google. Eine Temperatur außerhalb des für das Gerät festgelegten Bereichs wird abgelehnt, bevor sie Ihren Flow erreicht. Relative Änderungen werden nicht geprüft, achten Sie deshalb in der Funktion auf die Grenzen Ihrer Heizung.

## Der Modus Ein {#on}

Ein ist ein Google-Modus. Wenn Google ein Thermostat einschaltet, erhält Ihr Flow `SetThermostatMode` mit `ON`. Google meint damit „zurück zu dem Modus vor dem Ausschalten“. Der Status-Node akzeptiert `ON` nicht als `thermostatMode`, melden Sie es also nicht. Schalten Sie Ihre Heizung auf ihren letzten Modus zurück und melden Sie diesen Modus, etwa `HEAT`. Der Flow oben macht das.
