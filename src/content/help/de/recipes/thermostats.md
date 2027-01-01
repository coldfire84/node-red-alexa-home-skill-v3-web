---
title: "Thermostate: Temperatur und Modus"
summary: Stellen Sie eine Zieltemperatur und einen Modus ein, und zeigen Sie die Raumtemperatur an.
order: 4
source: 4
related: devices/types, state/report-state, reference/state-messages
---

**Gerätetyp:** Thermostat/Klimaanlage. **Schnittstelle:** Thermostat. Bei einem neuen Gerät wird Temperatursensor mit ausgewählt, damit die Raumtemperatur gemeldet wird; heben Sie die Auswahl auf, wenn Ihr Thermostat keinen Sensor hat. Fügen Sie Luftfeuchtigkeit hinzu, um auch die Luftfeuchtigkeit zu melden; Google zeigt beide an. Wählen Sie die Modi, die Ihre Heizung hat; Heizen oder Kühlen ist Pflicht. Schalten Sie **Status melden** ein. Ein Thermostat hat eine Zieltemperatur: Thermostate mit getrennten Zielwerten für Heizen und Kühlen werden nicht unterstützt.

Google zeigt die Luftfeuchtigkeit nur an, solange das Thermostat seinen Modus, seine Zieltemperatur und die Raumtemperatur meldet.

```warning
Ein Fahrenheit-Thermostat, das mit Google verwendet wird, benötigt Version 0.6.0 der Node-RED-Nodes, die die Befehle von Google mit der Skala des Geräts kennzeichnen.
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

Temperaturen kommen in der Skala des Geräts an, von Alexa und von Google, und `msg.temperatureScale` ist auf `CELSIUS` oder `FAHRENHEIT` gesetzt. Der Dienst rechnet eine Anfrage in der anderen Skala um, auf das nächste halbe Grad Celsius oder ganze Grad Fahrenheit. Eine Temperatur außerhalb des für das Gerät festgelegten Bereichs wird abgelehnt, bevor sie Ihren Flow erreicht. Auch eine Änderung wird geprüft, sobald der Dienst die Zieltemperatur kennt, melden Sie diese also aus Ihrem Flow.

## Der Modus Ein {#on}

Ein ist ein Google-Modus. Wenn Google ein Thermostat einschaltet, erhält Ihr Flow `SetThermostatMode` mit `ON`. Google meint damit „zurück zu dem Modus vor dem Ausschalten“. Der Status-Node akzeptiert `ON` nicht als `thermostatMode`, melden Sie es also nicht. Schalten Sie Ihre Heizung auf ihren letzten Modus zurück und melden Sie diesen Modus, etwa `HEAT`. Der Flow oben macht das.
