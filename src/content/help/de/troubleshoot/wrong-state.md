---
title: Die App zeigt den falschen Status
summary: Wenn die Alexa oder Google App ein Licht als aus anzeigt, obwohl es an ist, oder eine alte Temperatur.
order: 3
source: 1
related: state/report-state, reference/state-messages
---

Die Apps zeigen den letzten Status, den Ihr Flow gemeldet hat. Ist er falsch, meldet der Flow eine Änderung nicht.

1. **Ist Status melden** für das Gerät eingeschaltet? Siehe [Status melden](/help/state/report-state).
2. **Erhält der Status-Node die Änderung?** Fügen Sie vor dem Status-Node einen debug-Node hinzu. Änderungen am Gerät selbst (seine Taste, ein Timer) brauchen eine Out-of-Band-Aktualisierung aus Ihrem Flow.
3. **Hat die Nachricht das richtige Format?** Sie muss `msg.payload.state` mit den richtigen Namen und Werten sein. Siehe [Statusnachrichten](/help/reference/state-messages). Achten Sie auf Warnungen in der Debug-Seitenleiste von Node-RED.
4. **Ist `msg.acknowledge` true?** Bei ausgeschaltetem Auto Acknowledge kommen Befehle mit `false` an, und ihr Status wird nicht gemeldet.
5. **Relative Änderungen:** „heller“ oder „erhöhe die Temperatur“ werden nicht in einen Status umgewandelt. Melden Sie stattdessen den resultierenden Wert.
6. **Zweimal derselbe Wert:** Eine Meldung, die mit der letzten identisch ist, wird verworfen, sodass wiederholte kleine Änderungen verloren gehen können. Melden Sie das Ergebnis (`volume: 40`), nicht eine Änderung (`volumeDelta: 5`).
