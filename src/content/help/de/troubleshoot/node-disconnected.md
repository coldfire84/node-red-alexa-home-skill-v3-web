---
title: "Der Node zeigt „disconnected“"
summary: Wenn Node-RED keine Verbindung zum Dienst herstellen kann.
order: 6
source: 3
related: start/install-nodes, troubleshoot/linking-fails
---

Die Node-RED-Nodes verbinden sich mit Ihrem Benutzernamen und Passwort über eine verschlüsselte Verbindung mit dem Dienst.

1. **Konto bestätigt?** Die Nodes können sich erst verbinden, wenn Ihre E-Mail-Adresse bestätigt ist.
2. **Benutzername und Passwort:** Doppelklicken Sie auf den Node, öffnen Sie Ihr Konto mit der Stift-Schaltfläche und wählen Sie **Check account**. Es zeigt Ihnen, ob Benutzername und Passwort funktionieren und wie viele Geräte das Konto hat. Wenn Sie Ihr Passwort auf dieser Website geändert haben, geben Sie hier das neue ein.
3. **Hostnamen:** **MQTT Hostname** und **Web API Hostname** sollten unverändert bleiben.
4. **Netzwerk:** Node-RED muss das Internet über Port 8883 (MQTT über TLS) und Port 443 (HTTPS) erreichen. Version 0.5.0 der Nodes verwendet nur Port 8883 und prüft das Zertifikat des Servers. Ist Port 8883 gesperrt, können sich die Nodes nicht verbinden. Ältere Versionen wichen ohne Verschlüsselung auf Port 1883 aus, 0.5.0 tut das nie.
5. **Versionen:** Version 0.5.0 der Nodes braucht Node-RED 4.1 oder neuer und Node.js 22.9 oder neuer. Bei älteren Versionen bleiben Sie bei Version 0.4.
6. **Passwort prüfen:** Öffnen Sie [/api/v1/devices](/api/v1/devices) in Ihrem Browser und melden Sie sich mit Ihrem Benutzernamen und Passwort an. Sie sollten eine Textseite über Ihre Geräte sehen. Wenn Sie einen Fehler erhalten, [setzen Sie Ihr Passwort zurück](/lost-password).

Wenn der Dienst die Verbindung ablehnt, zeigt der Node den Grund darunter an, zum Beispiel „refused: not authorized“. Das Node-RED-Log zeigt, was die Nodes tun, einschließlich ihrer Version, wenn sie sich verbinden. Siehe [Um Hilfe bitten](/help/troubleshoot/asking-for-help).
