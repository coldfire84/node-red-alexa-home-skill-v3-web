---
title: Gerätetypen und was jeder Assistent unterstützt
summary: Wählen Sie den richtigen Typ und die richtigen Schnittstellen, und sehen Sie, was Alexa und Google damit machen.
order: 1
source: 7
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Jedes Gerät hat einen **Gerätetyp** (was es ist) und eine oder mehrere **Schnittstellen** (was es kann). Der Typ bestimmt das Symbol und die Wörter, die die Assistenten verstehen. Die Schnittstellen bestimmen, welche Befehle Ihren Flow erreichen.

Alexa erhält jede Schnittstelle. Google erhält die Schnittstellen, für die es eine passende Google-Funktion gibt, und nur für Gerätetypen, die Google unterstützt. Sie brauchen keine getrennten Geräte für Alexa und Google.

## Gerätetypen {#types}

| Gerätetyp | Alexa | Google | Geeignet für |
|---|---|---|---|
| Licht/Glühbirne | Ja | Ja | Lampen, Glühbirnen, LED-Streifen |
| Smarte Steckdose | Ja | Ja | Alles, was eingesteckt ist: Ventilatoren, Heizlüfter, Wasserkocher |
| Smarter Schalter | Ja | Ja | Wandschalter und Relais |
| Ventilator | Ja | Ja | Ventilatoren mit Stufen |
| Innenjalousie, Außenjalousie | Ja | Ja | Jalousien, Vorhänge, Markisen |
| Thermostat/Klimaanlage | Ja | Ja | Heizung, Klimaanlage |
| Smartes Schloss | Ja | Ja | Türschlösser |
| Aktivität/Szene | Ja | Ja | Mehrere Geräte auf einmal („Filmabend“) |
| Multimedia | Ja | Ja | Fernseher, Mediaplayer, Receiver |
| Lautsprecher | Ja | Ja | Verstärker und Lautsprecher |
| Kontaktsensor | Ja | Ja | Türen und Fenster |
| Bewegungsmelder | Ja | Ja | Bewegungsmelder |
| Temperatur-/Feuchtigkeitssensor | Ja | Ja | Raum- oder Außentemperatur und Luftfeuchtigkeit |
| Erweitert/Sonstiges | Ja | Nein | Alles andere (nur Alexa) |

## Schnittstellen {#interfaces}

| Schnittstelle | Was Sie sagen können | Alexa | Google |
|---|---|---|---|
| Ein/Aus | „Schalte Küchenlicht ein“ | Ja | Ja |
| Helligkeit | „Stelle Wohnzimmerlicht auf 50 %“, „Dimme Wohnzimmerlicht“ | Ja | Wert einstellen |
| Farbe | „Stelle Wohnzimmerlicht auf Grün“ | Ja | Ja |
| Farbtemperatur | „Stelle Wohnzimmerlicht auf Warmweiß“, „Mach es kühler“ | Ja | Weißton einstellen |
| Prozent | „Stelle Schlafzimmerventilator auf 50 %“ | Ja | Nein |
| Bereich | „Öffne Küchenjalousie“, „Stelle die Ventilatorstufe auf 3“ | Ja | Jalousien, Ventilatoren und Thermostate |
| Thermostat | „Stelle Thermostat auf 21 Grad“ | Ja | Ja |
| Schloss | „Verriegle Haustür“ | Ja | Ja, mit optionaler PIN |
| Szene | „Schalte Filmabend ein“ | Einschalten, und ausschalten, wenn eingestellt | Einschalten, und ausschalten, wenn eingestellt |
| Eingang | „Wechsle den Eingang von AV-Receiver auf HDMI 1“ | Ja | Ja |
| Kanal | „Schalte Wohnzimmerfernseher auf Kanal 101“ | Ja | Nach Nummer |
| Wiedergabe | „Pausiere Küchenfernseher“ | Ja | Pause, Fortsetzen, Stopp, Weiter, Zurück |
| Lautsprecher | „Stelle die Lautstärke von AV-Receiver auf 50“ | Ja | Lautstärke und Stummschaltung |
| Lautsprecher (einfach) | „Mach AV-Receiver lauter“ | Ja | Lauter und leiser, Stummschaltung |
| Kontaktsensor | „Ist Küchenfenster offen?“ | Ja | Ja |
| Bewegungsmelder | Startet eine Alexa-Routine | Ja | Wird in der Google Home App angezeigt |
| Temperatursensor | „Wie ist die Temperatur im Wohnzimmer?“ | Ja | Ja |
| Feuchtigkeitssensor | Wird beim Gerät angezeigt; Alexa führt dafür keine Sprachbefehle auf | Ja | Ja |

Version 0.5.0 der Node-RED-Nodes gibt jeden Befehl in dieser Tabelle an Ihren Flow weiter, egal welcher Assistent ihn sendet. Was ankommt, sehen Sie unter [Nachrichten für jede Schnittstelle](/help/reference/messages). Die Namen der Eingänge stehen unter [Fernseher und Receiver](/help/recipes/locks-scenes-media#inputs).

## Gut zu wissen {#notes}

- **Thermostate** haben eine Zieltemperatur. Thermostate mit getrennten Zielwerten für Heizen und Kühlen werden nicht unterstützt. Sie brauchen den Modus Heizen oder Kühlen (Alexa verlangt einen davon). Temperaturen erreichen Ihren Flow in der Skala des Geräts, von Alexa und von Google. Ein Thermostat in Fahrenheit, das Sie mit Google verwenden, braucht Version 0.6.0 der Node-RED-Nodes.
- **Bereich** reicht bei Jalousien von 0 (geschlossen) bis 100 (offen) und bei anderen Geräten von 0 bis 10, mit niedrig (1), mittel (5) und hoch (10).
- **In Google Home als Vorhang anzeigen** (bei Innenjalousie) gibt die Jalousie an Google als Vorhang weiter, der dieselben Befehle annimmt. Alexa erhält weiterhin eine Jalousie.
- **Farbtemperatur** braucht einen Bereich in ganzen Kelvin von 1000 bis 10000. Die benannten Weißtöne von Alexa reichen von 2200 (Warmweiß) bis 7000 (Kaltweiß).
- **Lautsprecher (einfach)** lässt sich nicht auf eine Lautstärke einstellen. Alexa und Google machen ihn in Stufen lauter oder leiser.
- **Kann ausgeschaltet werden** (bei Aktivität/Szene) lässt Sie eine Szene per Sprache ausschalten. Siehe [Eine Szene ausschalten](/help/recipes/locks-scenes-media#scene-off).
- **Lautsprecher (einfach)** mit Google und **Kann ausgeschaltet werden** brauchen Version 0.5.0 der Node-RED-Nodes. Sie werden angeboten, sobald der Dienst auf Ihrem Konto eine Bridge mit dieser Version gesehen hat und keine ältere.
- **Sensoren** nehmen keine Befehle an. Schalten Sie Status melden ein und senden Sie ihren Status aus Ihrem Flow. Google zeigt einen Sensor an, sobald der Dienst Google Ihre Geräteliste gesendet hat, und seinen Wert, sobald Ihr Flow einen gemeldet hat.
- Der Temperaturbereich eines Thermostats geht auch an Google. Daher bietet Google nur Temperaturen in diesem Bereich an.
- **Luftfeuchtigkeit** lässt sich zu einem Temperatursensor oder einem Thermostat hinzufügen. Dafür ist Version 0.6.0 der Node-RED-Nodes nötig, die `humidity` an den Dienst senden.
- Die Funktionen von Alexa unterscheiden sich je nach Land und Sprache. Amazon führt sie in seiner [Liste der Schnittstellen](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html) auf.

## Namen in der Dokumentation von Alexa und Google {#names}

Amazon und Google haben jeweils einen eigenen Namen für jede Schnittstelle. Mit diesen Namen finden Sie sie in der Entwicklerdokumentation von [Alexa](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html) und [Google](https://developers.home.google.com/cloud-to-cloud/traits).

| Schnittstelle | Alexa-Schnittstelle | Google-Trait |
|---|---|---|
| Ein/Aus | `Alexa.PowerController` | `OnOff` |
| Helligkeit | `Alexa.BrightnessController` | `Brightness` |
| Farbe | `Alexa.ColorController` | `ColorSetting` |
| Farbtemperatur | `Alexa.ColorTemperatureController` | `ColorSetting` |
| Prozent | `Alexa.PercentageController` | keine |
| Bereich | `Alexa.RangeController` | `OpenClose` (Jalousien), `FanSpeed` (Ventilatoren und Thermostate) |
| Thermostat | `Alexa.ThermostatController`, ein Sollwert | `TemperatureSetting` |
| Schloss | `Alexa.LockController` | `LockUnlock` |
| Szene | `Alexa.SceneController` | `Scene` |
| Eingang | `Alexa.InputController` | `InputSelector` |
| Kanal | `Alexa.ChannelController` | `Channel` |
| Wiedergabe | `Alexa.PlaybackController` | `TransportControl`, `MediaState` |
| Lautsprecher | `Alexa.Speaker` | `Volume` |
| Lautsprecher (einfach) | `Alexa.StepSpeaker` | `Volume` (nur in eine Richtung, ohne Lautstärkewert) |
| Kontaktsensor | `Alexa.ContactSensor` | `OpenClose` |
| Bewegungsmelder | `Alexa.MotionSensor` | `OccupancySensing` |
| Temperatursensor | `Alexa.TemperatureSensor` | `TemperatureSetting` (Raumtemperatur) |
| Feuchtigkeitssensor | `Alexa.HumiditySensor` | `HumiditySetting` (Sensoren), `TemperatureSetting` (Thermostate) |
