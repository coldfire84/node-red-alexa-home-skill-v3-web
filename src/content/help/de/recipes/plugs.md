---
title: "Steckdosen und Schalter: ein und aus"
summary: Steuern Sie eine smarte Steckdose oder einen Schalter, und halten Sie die Apps aktuell, wenn jemand die Taste am Gerät drückt.
order: 3
source: 1
related: state/report-state, guides/mqtt-tasmota
device: PowerController
---

**Gerätetyp:** Smarte Steckdose oder Smarter Schalter. **Schnittstelle:** Ein/Aus. Funktioniert mit Alexa und Google. Schalten Sie für das Gerät **Status melden** ein.

## Was Sie sagen können {#say}

```say
„Alexa, schalte [[device]] aus“
„Hey Google, schalte [[device]] ein“
```

## Der Flow {#flow}

Die obere Reihe sendet Befehle an die Steckdose. Die untere Reihe hört auf die eigenen Meldungen der Steckdose: Wenn jemand die Taste an der Steckdose drückt, zeigen auch Alexa und Google den neuen Status. Das nennt man eine Out-of-Band-Aktualisierung.

```flow plugs
```

## Importieren {#import}

1. Wählen Sie **Flow kopieren**, öffnen Sie dann in Node-RED das Hauptmenü und wählen Sie **Import**. Fügen Sie den Flow ein und wählen Sie **Import**.
2. Doppelklicken Sie auf jeden **alexa-smart-home-v3**-Node (und seinen Status-Node), wählen Sie Ihr Konto und Ihr Gerät und dann **Done**.
3. Wählen Sie Ihren MQTT-Broker in beiden MQTT-Nodes. Der Flow verwendet das Tasmota-Topic [[topic]], gebildet aus dem Namen Ihres Geräts. Wenn Ihre Steckdose ein anderes Topic verwendet, ändern Sie es in der Funktion und im **mqtt in**-Node.
4. Wählen Sie **Deploy**. Unter dem Node des Geräts sehen Sie **connected**.

## Was in Ihrem Flow ankommt {#messages}

| Sie sagen | msg.command | msg.payload |
|---|---|---|
| „schalte ein“ | `TurnOn` | `"ON"` |
| „schalte aus“ | `TurnOff` | `"OFF"` |
