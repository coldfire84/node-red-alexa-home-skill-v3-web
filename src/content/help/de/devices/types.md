---
title: Gerätetypen und was jeder Assistent unterstützt
summary: Wählen Sie den richtigen Typ und die richtigen Schnittstellen, und sehen Sie, was Alexa und Google damit machen.
order: 1
source: 1
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Jedes Gerät hat einen **Gerätetyp** (was es ist) und eine oder mehrere **Schnittstellen** (was es kann). Der Typ bestimmt das Symbol und die Wörter, die die Assistenten verstehen; die Schnittstellen bestimmen, welche Befehle Ihren Flow erreichen.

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
| Kontaktsensor | Ja | Nein | Türen und Fenster |
| Bewegungsmelder | Ja | Nein | Bewegungsmelder |
| Temperatursensor | Ja | Nein | Raum- oder Außentemperatur |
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
| Szene | „Schalte Filmabend ein“ | Ja | Ja |
| Eingang | „Wechsle den Eingang von AV-Receiver auf HDMI 1“ | Ja | Wird nicht an Node-RED weitergegeben |
| Kanal | „Schalte Wohnzimmerfernseher auf Kanal 101“ | Ja | Wird nicht an Node-RED weitergegeben |
| Wiedergabe | „Pausiere Küchenfernseher“ | Ja | Nein |
| Lautsprecher | „Stelle die Lautstärke von AV-Receiver auf 50“ | Ja | Nur Lautstärke |
| Lautsprecher (einfach) | „Mach AV-Receiver lauter“ | Ja | Nein |
| Kontaktsensor | „Ist Küchenfenster offen?“ | Ja | Nein |
| Bewegungsmelder | Startet eine Alexa-Routine | Ja | Nein |
| Temperatursensor | „Wie ist die Temperatur im Wohnzimmer?“ | Ja | Nein |

„Wird nicht an Node-RED weitergegeben“: Der Dienst empfängt diese Google-Befehle, aber die aktuellen Node-RED-Nodes (Version 0.4.68) geben sie nicht an Ihren Flow weiter und zeigen stattdessen die Warnung „Google Assistant command unsupported!“. Verwenden Sie dafür Alexa.

## Gut zu wissen {#notes}

- **Thermostate** brauchen den Modus Heizen oder Kühlen (Alexa verlangt einen davon). Google verwendet immer Grad Celsius, egal welche Skala Sie einstellen. Verwenden Sie deshalb Celsius für ein Thermostat, das Sie mit Google steuern.
- **Bereich** reicht bei Jalousien von 0 (geschlossen) bis 100 (offen) und bei anderen Geräten von 0 bis 10, mit niedrig (1), mittel (5) und hoch (10).
- **Farbtemperatur** braucht einen Bereich in ganzen Kelvin von 1000 bis 10000. Die benannten Weißtöne von Alexa reichen von 2200 (Warmweiß) bis 7000 (Kaltweiß).
- **Sensoren** nehmen keine Befehle an. Schalten Sie Status melden ein und senden Sie ihren Status aus Ihrem Flow.
- Die Funktionen von Alexa unterscheiden sich je nach Land und Sprache. Amazon führt sie in seiner [Liste der Schnittstellen](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html) auf.
