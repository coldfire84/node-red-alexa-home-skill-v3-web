---
title: Die Node-RED-Nodes installieren
summary: Fügen Sie die Nodes zu Node-RED hinzu und melden Sie sich mit Ihrem Konto an.
order: 4
step: 3
source: 2
contexts: linking
---

## Installieren {#install}

1. Öffnen Sie in Node-RED das Hauptmenü (die drei Striche oben rechts) und wählen Sie **Manage palette**.
2. Öffnen Sie den Reiter **Install** und suchen Sie nach `node-red-contrib-alexa-smart-home`.
3. Wählen Sie **Install**. Die Nodes erscheinen in der Palette in der Gruppe **alexa**.

![Die Node-RED-Palette: die Nodes suchen und installieren](/static/help/install-nodes.webp)

## Anmelden {#sign-in}

1. Ziehen Sie einen **alexa-smart-home-v3**-Node in Ihren Arbeitsbereich und doppelklicken Sie darauf.
2. Wählen Sie neben **Account** den Stift-Button, um ein Konto hinzuzufügen.
3. Geben Sie Ihren Benutzernamen [[username]] und Ihr Passwort für diese Website ein und wählen Sie dann **Add**.
4. Wählen Sie Ihr Gerät aus der Liste **Device**. Wenn Sie es gerade erst angelegt haben, nutzen Sie den Aktualisieren-Button neben der Liste.
5. Wählen Sie **Done** und dann **Deploy**.

![Die Kontoeinstellungen des Nodes mit den Feldern für Benutzername und Passwort](/static/help/account-config.webp)

```tip
Lassen Sie **MQTT Hostname** und **Web API Hostname** unverändert. Sie fügen Ihr Konto einmal hinzu und verwenden es in jedem Flow.
```

## Prüfen, ob es geklappt hat {#check}

Unter dem Node sehen Sie einen grünen Punkt und **connected**. Steht dort **disconnected**, lesen Sie [Der Node zeigt „disconnected“](/help/troubleshoot/node-disconnected).

## Aktualisieren {#update}

1. Öffnen Sie in Node-RED das Hauptmenü und wählen Sie **Manage palette**.
2. Suchen Sie im Reiter **Nodes** nach `node-red-contrib-alexa-smart-home` und wählen Sie **update to** mit der neuen Versionsnummer.
3. Starten Sie Node-RED neu, wenn Sie dazu aufgefordert werden. Die neue Version läuft nach dem Neustart.

Sobald Node-RED wieder verbunden ist, zeigt **Meine Geräte** die neue Version unter **Add-in**.
