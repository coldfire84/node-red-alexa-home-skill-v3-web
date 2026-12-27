---
title: "Alexa sagt „Gerät reagiert nicht“"
summary: Prüfungen der Reihe nach, für ein Gerät oder für alle.
order: 1
source: 1
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

Grenzen Sie das Problem zuerst ein.

- **Alle Geräte ausgefallen?** Beginnen Sie mit dem Konto und der Verbindung von Node-RED: Prüfungen 1 bis 3.
- **Ein Gerät?** Beginnen Sie mit dem Flow dieses Geräts: Prüfungen 4 bis 6.
- **Hat es nie funktioniert?** Gehen Sie [Erste Schritte](/help/start) noch einmal durch.

## 1. Ist der Node verbunden? {#connected}

Sehen Sie in Node-RED unter einen beliebigen **alexa-smart-home-v3**-Node. Dort sollte **connected** mit einem grünen Punkt stehen. Wenn nicht, lesen Sie [Der Node zeigt „disconnected“](/help/troubleshoot/node-disconnected).

## 2. Erreicht der Befehl Node-RED? {#debug}

Fügen Sie hinter dem **alexa-smart-home-v3**-Node des Geräts einen **debug**-Node hinzu, stellen Sie ihn so ein, dass er die vollständige Nachricht zeigt, und wählen Sie Deploy. Geben Sie den Sprachbefehl erneut und beobachten Sie die Debug-Seitenleiste.

- Eine Nachricht kommt an: Dienst und Node sind in Ordnung. Weiter mit Prüfung 4.
- Nichts kommt an: weiter mit Prüfung 3.

## 3. Ist das Konto verknüpft? {#linked}

Öffnen Sie die Alexa oder Google Home App und prüfen Sie, ob der Skill oder Dienst noch verknüpft ist. Wenn Sie Ihr Passwort geändert oder die Verbindungen entfernt haben, verknüpfen Sie erneut: [Alexa verbinden](/help/start/connect-alexa) oder [Google Home verbinden](/help/start/connect-google).

## 4. Bestätigt der Node den Befehl? {#acknowledge}

Bei ausgeschaltetem **Auto Acknowledge** muss Ihr Flow innerhalb von 2 Sekunden antworten, sonst sagt Alexa, dass das Gerät nicht reagiert. Schalten Sie es wieder ein, oder lesen Sie [Befehle bestätigen](/help/state/acknowledge).

## 5. Ist Status melden an, ohne dass ein Status gesendet wird? {#report-state}

Wenn **Status melden** eingeschaltet ist, Ihr Flow aber nie einen Status sendet, zeigt Alexa das Gerät möglicherweise als nicht reagierend an. Senden Sie einen Status, oder schalten Sie Status melden aus: siehe [Status melden](/help/state/report-state).

## 6. Wurde das Gerät umbenannt oder geändert? {#renamed}

Alexa verwendet den neuen Namen wenige Sekunden nach dem Speichern. Prüfen Sie, ob der Name, den Sie sagen, mit dem Namen unter **Meine Geräte** übereinstimmt, und passen Sie Routinen an, die den alten Namen verwendet haben.

## Immer noch nicht gelöst? {#still}

Prüfen Sie, ob Sie eine [Grenze](/help/troubleshoot/limits) erreicht haben, und lesen Sie dann [Um Hilfe bitten](/help/troubleshoot/asking-for-help).
