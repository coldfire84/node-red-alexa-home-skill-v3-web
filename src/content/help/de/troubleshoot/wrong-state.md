---
title: Die App zeigt den falschen Status
summary: Wenn die Alexa oder Google App ein Licht als aus anzeigt, obwohl es an ist, oder eine alte Temperatur.
order: 3
source: 3
related: state/report-state, reference/state-messages
---

Die Apps zeigen den letzten Status, den Ihr Flow gemeldet hat. Ist er falsch, meldet der Flow eine Änderung nicht.

1. **Ist Status melden** für das Gerät eingeschaltet? Siehe [Status melden](/help/state/report-state).
2. **Erhält der Status-Node die Änderung?** Fügen Sie vor dem Status-Node einen debug-Node hinzu. Änderungen am Gerät selbst (seine Taste, ein Timer) brauchen eine Out-of-Band-Aktualisierung aus Ihrem Flow.
3. **Hat die Nachricht das richtige Format?** Sie muss `msg.payload.state` mit den richtigen Namen und Werten sein. Siehe [Statusnachrichten](/help/reference/state-messages). Achten Sie auf Warnungen in der Debug-Seitenleiste von Node-RED: Der Status-Node sagt, was zu korrigieren ist, zum Beispiel `brightness must be a whole number from 0 to 100; got 500`.
4. **Ist `msg.acknowledge` true?** Bei ausgeschaltetem Auto Acknowledge kommen Befehle mit `false` an, und ihr Status wird nicht gemeldet.
5. **Relative Änderungen:** Bei „heller“ oder „erhöhe die Temperatur“ addiert der Status-Node die Änderung zum letzten Status, den er gemeldet hat. Mit Version 0.6.0 der Node-RED-Nodes behält er diesen Status bei einem Deploy, und nach dem Start von Node-RED verwendet er den letzten Status, den der Dienst hat, sobald er die Geräteliste hat. Ältere Versionen kennen den Status nach einem Start oder einem Deploy nicht. Senden Sie den tatsächlichen Status des Geräts einmal aus Ihrem Flow, und nach jeder Änderung am Gerät selbst.
6. **Zweimal derselbe Wert:** Eine Wiederholung des letzten Status, den Ihr Flow gesendet hat, wird verworfen, und Meldungen innerhalb einer halben Sekunde werden zusammengefasst. Melden Sie, wo möglich, das Ergebnis (`volume: 40`) statt einer Änderung (`volumeDelta: 5`), damit die App den tatsächlichen Wert zeigt.
