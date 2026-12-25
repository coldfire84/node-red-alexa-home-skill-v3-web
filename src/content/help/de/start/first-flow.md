---
title: Ihr erster Flow
summary: Sehen Sie, wie ein Sprachbefehl in Node-RED ankommt. Ganz ohne smarte Geräte.
order: 7
step: 5
source: 1
---

Dieser Flow zeigt jeden Befehl in der Debug-Seitenleiste von Node-RED an. So können Sie alles testen, bevor Sie echte Geräte anschließen.

```flow first-flow
```

## Importieren {#import}

1. Wählen Sie oben **Flow kopieren**.
2. Öffnen Sie in Node-RED das Hauptmenü und wählen Sie **Import**.
3. Fügen Sie den Flow ein und wählen Sie **Import**. Klicken Sie dann in Ihren Arbeitsbereich, um ihn zu platzieren.
4. Doppelklicken Sie auf den **alexa-smart-home-v3**-Node, wählen Sie Ihr Konto und Ihr Gerät und dann **Done**.
5. Wählen Sie **Deploy**.

## Ausprobieren {#try}

1. Öffnen Sie in Node-RED die Debug-Seitenleiste (das Käfer-Symbol oben rechts).
2. Sagen Sie „Alexa, schalte [[device]] ein“ oder „Hey Google, schalte [[device]] ein“.
3. In der Seitenleiste erscheint eine Nachricht, in der `msg.command` auf `TurnOn` und `msg.payload` auf `"ON"` gesetzt ist.

```check
Ihr Sprachbefehl funktioniert. Ersetzen Sie als Nächstes den Debug-Node durch etwas, das ein echtes Gerät steuert: Die [Flow-Rezepte](/help/recipes) zeigen, wie es geht.
```

Wenn nichts ankommt, lesen Sie [Alexa sagt, dass das Gerät nicht reagiert](/help/troubleshoot/not-responding).
