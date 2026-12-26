---
title: So funktioniert es
summary: Was zwischen „Alexa, schalte die Lampe ein“ und Ihrem Node-RED-Flow passiert.
order: 1
source: 2
---

Diese Website verbindet Alexa und Google Home mit Ihrem eigenen Node-RED. Sie beschreiben hier Ihre Geräte, verknüpfen Ihr Alexa- oder Google-Konto, und Node-RED erhält jeden Befehl als Nachricht, auf die Ihr Flow reagieren kann.

```sources
```

```diagram
voice | Sie sprechen | „Alexa, schalte die Lampe ein“
cloud | Alexa oder Google | Sendet den Befehl an diese Website
server | Diese Website | Leitet ihn über eine sichere Verbindung an Ihr Node-RED weiter
workflow | Ihr Flow | Erhält msg.command und msg.payload
light-bulb | Ihr Gerät | Schaltet sich ein, dann kann Ihr Flow den neuen Status melden
```

## Was Sie brauchen {#what-you-need}

- Node-RED, auf einem Heimserver, einem kleinen Einplatinencomputer oder einem anderen Computer, der immer läuft.
- Die Alexa App oder die Google Home App auf Ihrem Smartphone.
- Etwas zum Steuern: smarte Steckdosen, Lampen oder alles, womit Node-RED sprechen kann. Für den Anfang brauchen Sie gar keine Hardware: Ihr erster Flow zeigt den Befehl nur in Node-RED an.

## Die Schritte {#steps}

1. Erstellen und bestätigen Sie Ihr Konto.
2. Legen Sie Ihr erstes Gerät auf dieser Website an.
3. Installieren Sie die Node-RED-Nodes und melden Sie sich mit Ihrem Konto an.
4. Verbinden Sie Alexa oder Google Home oder beide.
5. Bauen Sie Ihren ersten Flow und probieren Sie einen Sprachbefehl aus.

Jeder Schritt dauert nur ein paar Minuten. Den anderen Assistenten können Sie jederzeit später hinzufügen.
