---
title: Befehle bestätigen
summary: Teilen Sie Alexa und Google mit, ob ein Befehl funktioniert hat, statt davon auszugehen.
order: 2
source: 2
related: state/report-state, reference/node-settings
---

Bei jedem **alexa-smart-home-v3**-Node ist **Auto Acknowledge** eingeschaltet, wenn Sie ihn hinzufügen. Der Node teilt Alexa oder Google dann sofort mit, dass der Befehl funktioniert hat. Das ist für fast jeden Flow richtig.

## Erst prüfen {#manual}

Wenn Sie prüfen möchten, ob das Gerät wirklich getan hat, was es sollte (etwa ein Garagentor), schalten Sie **Auto Acknowledge** aus und antworten Sie selbst:

1. Leiten Sie die Nachricht vom **alexa-smart-home-v3**-Node durch Ihre eigenen Nodes. Behalten Sie die ursprüngliche Nachricht bei: Ihre versteckten Felder (`msg._messageId`, `msg._endpointId`, `msg._confId`) kennzeichnen den Befehl.
2. Setzen Sie `msg.acknowledge` auf `true`, wenn es funktioniert hat, sonst auf `false`.
3. Senden Sie die Nachricht an einen **alexa-smart-home-v3-resp**-Node.

```warning
Antworten Sie innerhalb von 1 Sekunde nach dem Befehl. Alexa hört nach etwa 1,5 Sekunden auf zu warten, Google nach 2 Sekunden, und dann sagen sie, dass das Gerät nicht reagiert. Ein Antwort-Node, der eine verspätete Antwort erhält, zeigt in Node-RED eine Warnung.
```

Bei ausgeschaltetem Auto Acknowledge kommen Nachrichten mit `msg.acknowledge` auf `false` an. Setzen Sie es auf `true`, bevor sie auch einen Status-Node erreichen, sonst wird ihr Status nicht gemeldet.
