---
title: Node-Einstellungen
summary: Die Einstellungen des Konto-, Befehls-, Status- und Antwort-Nodes.
order: 3
source: 2
related: start/install-nodes, state/acknowledge
---

Das Paket `node-red-contrib-alexa-smart-home` fügt vier Nodes hinzu. Diese Seite beschreibt Version 0.5.0, die Node-RED 4.1 oder neuer und Node.js 22.9 oder neuer braucht. Der Bearbeitungsdialog jedes Nodes zeigt unten die Version.

| Node | Was er tut | Einstellungen |
|---|---|---|
| Konto (Konfiguration) | Meldet sich beim Dienst an | Username, Password, MQTT Hostname und Web API Hostname (unverändert lassen) |
| alexa-smart-home-v3 | Sendet jeden Befehl für ein Gerät in Ihren Flow | Account, Device, Auto Acknowledge, Topic (wird nach `msg.topic` kopiert) |
| alexa-smart-home-v3-state | Meldet den Status eines Geräts | Account, Device |
| alexa-smart-home-v3-resp | Beantwortet einen Befehl, wenn Auto Acknowledge ausgeschaltet ist | keine |

- Fügen Sie Ihr Konto einmal hinzu und verwenden Sie es in jedem Flow.
- In den Einstellungen des Kontos testet **Check account** Benutzername und Passwort, bevor Sie deployen. Es zeigt, wie viele Geräte das Konto hat, oder warum die Anmeldung fehlgeschlagen ist.
- Verwenden Sie pro Gerät einen Befehls-Node und einen Status-Node.
- Die Liste **Device** wird geladen, wenn Sie das Konto wählen. Wenn Sie auf dieser Website ein Gerät hinzugefügt haben, nutzen Sie die Aktualisieren-Schaltfläche neben der Liste, um es zu sehen.
- Unter jedem Node steht **connected** oder **disconnected**.

Version 0.5.0 hat keine Einstellung Context Store und keine Einstellung, um den Status nur für aufgelistete Geräte zu senden. Die Nodes behalten den letzten Status jedes Geräts im Arbeitsspeicher und senden den Status nur für Geräte in Ihrem Konto. Flows, die mit älteren Versionen erstellt wurden, funktionieren weiter.
