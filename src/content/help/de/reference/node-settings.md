---
title: Node-Einstellungen
summary: Die Einstellungen des Konto-, Befehls-, Status- und Antwort-Nodes.
order: 3
source: 1
related: start/install-nodes, state/acknowledge
---

Das Paket `node-red-contrib-alexa-smart-home` fügt vier Nodes hinzu. Diese Seite beschreibt Version 0.4.68.

| Node | Was er tut | Einstellungen |
|---|---|---|
| Konto (Konfiguration) | Meldet sich beim Dienst an | Username, Password, MQTT Hostname und Web API Hostname (unverändert lassen), Context Store (ein speicherbasierter Store) |
| alexa-smart-home-v3 | Sendet jeden Befehl für ein Gerät in Ihren Flow | Account, Device, Auto Acknowledge |
| alexa-smart-home-v3-state | Meldet den Status eines Geräts | Account, Device |
| alexa-smart-home-v3-resp | Beantwortet einen Befehl, wenn Auto Acknowledge ausgeschaltet ist | keine |

- Fügen Sie Ihr Konto einmal hinzu und verwenden Sie es in jedem Flow.
- Verwenden Sie pro Gerät einen Befehls-Node und einen Status-Node.
- Wenn Sie auf dieser Website ein Gerät hinzugefügt haben, nutzen Sie die Aktualisieren-Schaltfläche neben der Liste **Device**, um es zu sehen.
- Unter jedem Node steht **connected** oder **disconnected**.
