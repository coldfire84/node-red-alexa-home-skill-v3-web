---
title: "Sensoren: Temperatur, Luftfeuchtigkeit, Bewegung und Kontakt"
summary: Senden Sie Sensorwerte an Alexa und Google, um sie abzufragen oder um Alexa-Routinen zu starten.
order: 6
source: 4
related: state/report-state, reference/state-messages
---

**Gerätetypen:** Temperatur-/Feuchtigkeitssensor, Bewegungsmelder, Kontaktsensor, jeweils mit der gleichnamigen Schnittstelle. Fügen Sie einem Temperatursensor, der auch die Luftfeuchtigkeit misst, die Schnittstelle **Luftfeuchtigkeit** hinzu. Schalten Sie für jeden **Status melden** ein.

Sensoren nehmen keine Befehle an: Ihr Flow sendet ihre Werte an einen Status-Node.

## Was Sie sagen können {#say}

```say
„Alexa, wie ist die Temperatur im Wohnzimmer?“
„Alexa, ist Hintertür offen?“
```

Amazon führt keinen Sprachbefehl für die Luftfeuchtigkeit auf: Alexa erhält den Messwert, und die Alexa App zeigt ihn beim Gerät an.

Ein Bewegungs- oder Kontaktsensor kann auch eine Alexa-Routine starten: Erstellen Sie in der Alexa App eine Routine und wählen Sie den Sensor unter **Smart Home**, wenn Sie festlegen, wodurch sie startet.

## In Google Home {#google}

Google zeigt Temperatur-, Feuchtigkeits-, Bewegungs- und Kontaktsensoren in der Google Home App mit ihren Werten an. Ein Bewegungsmelder wird als belegt oder nicht belegt angezeigt.

```say
„Hey Google, wie ist die Temperatur im Wohnzimmer?“
```

Ein neuer Sensor zeigt erst einen Wert, wenn Ihr Flow einen gesendet hat. Bis dahin zeigt Google ihn als nicht bereit an.

## Der Flow {#flow}

Drei Reihen, eine pro Sensor. Jede hört auf ein Tasmota-Topic und sendet den Wert an den Status-Node dieses Sensors. Wählen Sie in jedem Status-Node ein anderes Gerät. Die erste Reihe sendet auch die Luftfeuchtigkeit, wenn der Sensor sie misst.

```flow sensors
```

## Was Sie senden {#state}

| Sensor | Zu sendender Status |
|---|---|
| Temperatur | `{ "temperature": 21.5 }` in der Skala des Geräts |
| Luftfeuchtigkeit | `{ "humidity": 48 }`, die relative Luftfeuchtigkeit von 0 bis 100 (benötigt die Node-RED-Nodes 0.6.0) |
| Bewegung | `{ "motion": "DETECTED" }` oder `"NOT_DETECTED"` |
| Kontakt | `{ "contact": "DETECTED" }` (offen) oder `"NOT_DETECTED"` (geschlossen) |

Amazon verlangt bei einem Bewegungsmelder mindestens 30 Sekunden zwischen `DETECTED` und `NOT_DETECTED` (siehe [Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html)). Viele Sensoren warten von selbst so lange. Wenn Ihrer früher zurückschaltet, halten Sie `NOT_DETECTED` in Ihrem Flow zurück, zum Beispiel mit einem trigger-Node.

Für die meisten Automatisierungen ist Node-RED selbst schneller und zuverlässiger als eine Alexa-Routine: Nutzen Sie Alexa, wenn Alexa etwas sagen soll oder Geräte steuern soll, die nur Alexa kennt.
