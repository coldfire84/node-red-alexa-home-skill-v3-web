---
title: "Sensoren: Temperatur, Bewegung und Kontakt"
summary: Senden Sie Sensorwerte an Alexa, um sie abzufragen oder um Alexa-Routinen zu starten.
order: 6
source: 2
related: state/report-state, reference/state-messages
---

**Gerätetypen:** Temperatursensor, Bewegungsmelder, Kontaktsensor, jeweils mit der gleichnamigen Schnittstelle. Schalten Sie für jeden **Status melden** ein. Google erhält diese Sensoren nicht.

Sensoren nehmen keine Befehle an: Ihr Flow sendet ihre Werte an einen Status-Node.

## Was Sie sagen können {#say}

```say
„Alexa, wie ist die Temperatur im Wohnzimmer?“
„Alexa, ist Hintertür offen?“
```

Ein Bewegungs- oder Kontaktsensor kann auch eine Alexa-Routine starten: Erstellen Sie in der Alexa App eine Routine und wählen Sie den Sensor unter **Smart Home**, wenn Sie festlegen, wodurch sie startet.

## Der Flow {#flow}

Drei Reihen, eine pro Sensor. Jede hört auf ein Tasmota-Topic und sendet den Wert an den Status-Node dieses Sensors. Wählen Sie in jedem Status-Node ein anderes Gerät.

```flow sensors
```

## Was Sie senden {#state}

| Sensor | Zu sendender Status |
|---|---|
| Temperatur | `{ "temperature": 21.5 }` in der Skala des Geräts |
| Bewegung | `{ "motion": "DETECTED" }` oder `"NOT_DETECTED"` |
| Kontakt | `{ "contact": "DETECTED" }` (offen) oder `"NOT_DETECTED"` (geschlossen) |

Amazon verlangt bei einem Bewegungsmelder mindestens 30 Sekunden zwischen `DETECTED` und `NOT_DETECTED` (siehe [Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html)). Viele Sensoren warten von selbst so lange. Wenn Ihrer früher zurückschaltet, halten Sie `NOT_DETECTED` in Ihrem Flow zurück, zum Beispiel mit einem trigger-Node.

Für die meisten Automatisierungen ist Node-RED selbst schneller und zuverlässiger als eine Alexa-Routine: Nutzen Sie Alexa, wenn Alexa etwas sagen soll oder Geräte steuern soll, die nur Alexa kennt.
