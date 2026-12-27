---
title: "Der Node zeigt „disconnected“"
summary: Wenn Node-RED keine Verbindung zum Dienst herstellen kann.
order: 6
source: 1
related: start/install-nodes, troubleshoot/linking-fails
---

Die Node-RED-Nodes verbinden sich mit Ihrem Benutzernamen und Passwort über eine verschlüsselte Verbindung mit dem Dienst.

1. **Konto bestätigt?** Die Nodes können sich erst verbinden, wenn Ihre E-Mail-Adresse bestätigt ist.
2. **Benutzername und Passwort:** Doppelklicken Sie auf den Node, öffnen Sie Ihr Konto mit der Stift-Schaltfläche und geben Sie beides erneut ein. Wenn Sie Ihr Passwort auf dieser Website geändert haben, geben Sie hier das neue ein.
3. **Hostnamen:** **MQTT Hostname** und **Web API Hostname** sollten unverändert bleiben.
4. **Netzwerk:** Node-RED muss das Internet über Port 8883 (MQTT über TLS) und Port 443 (HTTPS) erreichen. Ist Port 8883 gesperrt, weicht Version 0.4.68 der Nodes ohne Verschlüsselung auf Port 1883 aus; damit die Verbindung verschlüsselt bleibt, erlauben Sie 8883 und sperren Sie 1883.
5. **Passwort prüfen:** Öffnen Sie [/api/v1/devices](/api/v1/devices) in Ihrem Browser und melden Sie sich mit Ihrem Benutzernamen und Passwort an. Sie sollten eine Textseite über Ihre Geräte sehen. Wenn Sie einen Fehler erhalten, [setzen Sie Ihr Passwort zurück](/lost-password).

Das Node-RED-Log zeigt, was die Nodes tun, einschließlich ihrer Version: siehe [Um Hilfe bitten](/help/troubleshoot/asking-for-help).
