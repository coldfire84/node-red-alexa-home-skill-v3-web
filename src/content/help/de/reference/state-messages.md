---
title: Statusnachrichten
summary: Die Statusnamen und -werte, die der Status-Node akzeptiert, und welche Schnittstellen einen Status anzeigen.
order: 2
source: 2
related: state/report-state, troubleshoot/wrong-state
---

Senden Sie den Status an einen **alexa-smart-home-v3-state**-Node als `msg.payload.state`, mit einem oder mehreren dieser Namen:

| Name | Wert |
|---|---|
| `power` | `"ON"` oder `"OFF"` |
| `brightness` | eine ganze Zahl, 0 bis 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | 0 bis 360, 0 bis 1, 0 bis 1 (alle drei senden) |
| `colorTemperature` | Kelvin, eine ganze Zahl von 1000 bis 10000 |
| `percentage`, `percentageDelta` | eine ganze Zahl von 0 bis 100, eine Änderung von -100 bis 100 |
| `rangeValue`, `rangeValueDelta` | eine Zahl |
| `temperature` | eine Zahl, in der Skala des Geräts |
| `thermostatSetPoint`, `targetSetpointDelta` | -100 bis 100, eine Zahl |
| `thermostatMode` | `AUTO`, `COOL`, `ECO`, `EM_HEAT`, `HEAT` oder `OFF`, einer der Modi des Geräts |
| `lock` | `"LOCKED"` oder `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` oder `"NOT_DETECTED"` |
| `input` | ein Eingang, etwa `HDMI1` |
| `volume`, `volumeDelta`, `mute` | eine ganze Zahl von 0 bis 100, eine Änderung von -100 bis 100, `"ON"` oder `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } } }
```

Eine Nachricht, die Ihr Flow erstellt, ohne `msg.command`, braucht kein `msg.acknowledge`: Der Status-Node behandelt sie als bestätigt. Der Status-Node verwendet nur `msg.payload`, dazu `msg.command` und `msg.acknowledge`, wenn die Nachricht von einem Befehls-Node kommt. `msg.topic` ignoriert er.

Der Status-Node prüft jeden Wert, bevor er ihn sendet. Ein Wert außerhalb dieser Regeln wird nicht gesendet, und der Node warnt mit dem, was zu korrigieren ist, zum Beispiel `brightness must be a whole number from 0 to 100; got 500`. Ein Name, der nicht in der Liste steht, wird ebenfalls nicht gesendet. `thermostatMode` `ON` wird abgelehnt: Melden Sie stattdessen den Modus, in dem das Thermostat ist.

Die Namen, die auf Delta enden, ändern den gespeicherten Wert. Der Dienst braucht deshalb zuerst einen Wert.

## Welche Schnittstellen einen Status anzeigen {#support}

| Schnittstelle | Alexa App | Google Home |
|---|---|---|
| Ein/Aus, Helligkeit, Farbe, Farbtemperatur, Schloss, Bereich, Thermostat | Ja | Ja |
| Prozent, Kontaktsensor, Bewegungsmelder, Temperatursensor | Ja | Nein |
| Eingang, Lautsprecher | Nein | Ja |
| Kanal, Wiedergabe, Szene, Lautsprecher (einfach) | Nein | Nein |

Ein Bereichsstatus erreicht Google nur bei Jalousien, Ventilatoren und Thermostaten. Bei einem Thermostat zeigt Google auch die Raumtemperatur an, wenn Sie `temperature` senden.
