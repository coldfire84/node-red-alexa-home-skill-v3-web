---
title: Status in den Alexa und Google Apps anzeigen
summary: Lassen Sie die Apps anzeigen, ob ein Licht an ist, und lassen Sie Sensoren Alexa-Routinen starten.
order: 1
source: 2
contexts: report-state
related: state/acknowledge, reference/state-messages, troubleshoot/wrong-state
---

Mit der Statusmeldung zeigen die Alexa und Google Home Apps den Status Ihrer Geräte an, etwa ob ein Licht an ist oder wie warm der Raum ist, und Alexa-Routinen können von Sensoren gestartet werden. Sie ist optional: Sprachbefehle funktionieren auch ohne sie.

## Status melden einschalten {#turn-on}

1. Wählen Sie unter **Meine Geräte** beim Gerät **Bearbeiten**.
2. Schalten Sie unter **Statusmeldung** die Option **Status melden** ein und wählen Sie **Speichern**.

```warning
Schalten Sie Status melden bei jedem Gerät aus, für das Sie keinen Status senden. Sonst fragt Alexa nach einem Status, der sich nie ändert, und zeigt das Gerät möglicherweise als nicht reagierend an.
```

## Status aus Ihrem Flow senden {#send}

Fügen Sie für das Gerät einen **alexa-smart-home-v3-state**-Node hinzu und senden Sie ihm Nachrichten. Es gibt zwei Wege, und die meisten Flows nutzen beide:

1. **Nach einem Befehl:** Verbinden Sie den **alexa-smart-home-v3**-Node direkt mit dem Status-Node. Der Status-Node wandelt den Befehl für Sie in einen Status um, zum Beispiel `TurnOn` in `power: "ON"`.
2. **Wenn sich das Gerät von selbst ändert** (seine eigene Taste, ein Timer, eine andere App): Senden Sie den neuen Status aus Ihrem eigenen function-Node. Das ist eine Out-of-Band-Aktualisierung. Sie hat kein `msg.command` und braucht daher kein `msg.acknowledge`:

```js
return { payload: { state: { power: msg.payload } } };
```

Das [Rezept für Steckdosen](/help/recipes/plugs) zeigt beides. Verwenden Sie pro Gerät einen Status-Node, für dasselbe Gerät wie sein Befehls-Node.

## Was der Status-Node mit Befehlen macht {#limits}

- Relative Änderungen („heller“, „wärmer“, „erhöhe die Temperatur“) werden zum letzten Status addiert, den der Node gemeldet hat, und im gültigen Bereich gehalten. Bei „wärmer“ und „kühler“ geht er von einer Änderung um 500 Kelvin aus: Wenn Ihr Flow das Licht um einen anderen Wert ändert, melden Sie den tatsächlichen Wert.
- Nach dem Start von Node-RED, oder wenn ein Deploy die Nodes neu startet, kennt der Node den aktuellen Wert noch nicht. Bis dahin meldet er für Helligkeit und Farbtemperatur nichts und sendet bei Prozent, Bereich, Lautstärke und Zieltemperatur die Änderung. Senden Sie den Status des Geräts einmal, um ihn festzulegen.
- Google sendet Ventilatorstufen als `"S1"` bis `"S10"`. Der Status-Node meldet sie als `rangeValue` 1 bis 10. In einem Status, den Ihr Flow selbst erstellt, verwenden Sie die Zahl.
- Szenen, Kanalwechsel und Wiedergabe haben keinen Status. Der Status-Node ignoriert sie.
- Der Google-Thermostatmodus `ON` ist kein Status, den der Node akzeptiert: siehe [Thermostate](/help/recipes/thermostats#on).
- Kopieren Sie `msg.command` nicht in Ihre eigenen Statusnachrichten.

## Wann die Apps aktualisiert werden {#when}

Lichter, Steckdosen, Schlösser, Thermostate, Ventilatoren, Jalousien und (nur bei Alexa) Kontakt- und Bewegungssensoren werden in Alexa und Google sofort aktualisiert. Andere Gerätetypen zeigen den gespeicherten Status, wenn die App danach fragt, zum Beispiel wenn Sie das Gerät öffnen.

Die erste Meldung für ein Gerät wird sofort gesendet. Meldungen in der folgenden halben Sekunde werden zusammengefasst und gemeinsam gesendet: Ein späterer Wert ersetzt einen früheren, und Änderungen (die Namen, die auf Delta enden) werden addiert. Eine Wiederholung des letzten Status, den Ihr Flow gesendet hat, wird verworfen, außer bei Änderungen. Der Dienst verwirft außerdem eine Meldung, die dem Status entspricht, den er bereits hat.

Nicht jede Schnittstelle hat einen Status: siehe [Statusnachrichten](/help/reference/state-messages).
