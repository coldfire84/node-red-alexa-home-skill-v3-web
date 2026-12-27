---
title: Statusnachrichten
summary: Die Statusnamen und -werte, die der Status-Node akzeptiert, und welche Schnittstellen einen Status anzeigen.
order: 2
source: 1
related: state/report-state, troubleshoot/wrong-state
---

Senden Sie den Status an einen **alexa-smart-home-v3-state**-Node als `msg.payload.state`, mit einem oder mehreren dieser Namen:

| Name | Wert |
|---|---|
| `power` | `"ON"` oder `"OFF"` |
| `brightness` | 0 bis 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | 0 bis 360, 0 bis 1, 0 bis 1 (alle drei senden) |
| `colorTemperature` | Kelvin |
| `percentage`, `percentageDelta` | 0 bis 100, -100 bis 100 |
| `rangeValue`, `rangeValueDelta` | eine Zahl |
| `temperature` | eine Zahl, in der Skala des Geräts |
| `thermostatSetPoint`, `targetSetpointDelta` | eine Zahl |
| `thermostatMode` | einer der Modi des Geräts, in Großbuchstaben: `HEAT` |
| `lock` | `"LOCKED"` oder `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` oder `"NOT_DETECTED"` |
| `input` | ein Eingang, etwa `HDMI1` |
| `volume`, `volumeDelta`, `mute` | eine Zahl, eine Änderung, `"ON"` oder `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } }, "acknowledge": true }
```

Die Namen, die auf Delta enden, ändern den gespeicherten Wert. Der Dienst braucht deshalb zuerst einen Wert.

## Welche Schnittstellen einen Status anzeigen {#support}

| Schnittstelle | Alexa App | Google Home |
|---|---|---|
| Ein/Aus, Helligkeit, Farbe, Farbtemperatur, Schloss, Bereich, Thermostat | Ja | Ja |
| Prozent, Kontaktsensor, Bewegungsmelder, Temperatursensor | Ja | Nein |
| Eingang, Lautsprecher | Nein | Ja |
| Kanal, Wiedergabe, Szene, Lautsprecher (einfach) | Nein | Nein |

Ein Bereichsstatus erreicht Google nur bei Jalousien, Ventilatoren und Thermostaten. Bei einem Thermostat zeigt Google auch die Raumtemperatur an, wenn Sie `temperature` senden.
