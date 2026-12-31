---
title: Die Node-RED-Nodes installieren
summary: Fügen Sie die Nodes zu Node-RED hinzu und melden Sie sich mit Ihrem Konto an.
order: 4
step: 3
source: 3
contexts: linking
---

## Installieren {#install}

1. Öffnen Sie in Node-RED das Hauptmenü (die drei Striche oben rechts) und wählen Sie **Manage palette**.
2. Öffnen Sie den Reiter **Install** und suchen Sie nach `node-red-contrib-alexa-smart-home`.
3. Wählen Sie **Install**. Die Nodes erscheinen in der Palette in der Gruppe **alexa**.

Version 0.5.0 der Nodes braucht Node-RED 4.1 oder neuer und Node.js 22.9 oder neuer.

Sie können sie auch in einem Terminal installieren. Führen Sie `npm install node-red-contrib-alexa-smart-home` in Ihrem Node-RED-Benutzerverzeichnis aus (meist `~/.node-red`, oder `/data` im Docker-Container von Node-RED) und starten Sie Node-RED dann neu.

![Die Node-RED-Palette: die Nodes suchen und installieren](/static/help/install-nodes.webp)

## Anmelden {#sign-in}

1. Ziehen Sie einen **alexa-smart-home-v3**-Node in Ihren Arbeitsbereich und doppelklicken Sie darauf.
2. Wählen Sie neben **Account** den Stift-Button, um ein Konto hinzuzufügen.
3. Geben Sie Ihren Benutzernamen [[username]] und Ihr Passwort für diese Website ein. Wählen Sie **Check account**, um sie zu testen: Es zeigt, wie viele Geräte Ihr Konto hat. Wählen Sie dann **Add**.
4. Wählen Sie Ihr Gerät aus der Liste **Device**. Wenn Sie es gerade erst angelegt haben, nutzen Sie den Aktualisieren-Button neben der Liste.
5. Wählen Sie **Done** und dann **Deploy**.

![Die Kontoeinstellungen des Nodes mit den Feldern für Benutzername und Passwort](/static/help/account-config.webp)

```tip
Lassen Sie **MQTT Hostname** und **Web API Hostname** unverändert. Sie fügen Ihr Konto einmal hinzu und verwenden es in jedem Flow.
```

```warning
Schützen Sie den Node-RED-Editor mit einem Passwort, wie unter [Node-RED absichern](https://nodered.org/docs/user-guide/runtime/securing-node-red) beschrieben, und leiten Sie seinen Port (1880) nicht aus dem Internet weiter. Wer den Editor öffnen kann, kann Ihre Geräte steuern.
```

## Prüfen, ob es geklappt hat {#check}

Unter dem Node sehen Sie einen grünen Punkt und **connected**. Steht dort **disconnected**, lesen Sie [Der Node zeigt „disconnected“](/help/troubleshoot/node-disconnected).

## Aktualisieren {#update}

1. Öffnen Sie in Node-RED das Hauptmenü und wählen Sie **Manage palette**.
2. Suchen Sie im Reiter **Nodes** nach `node-red-contrib-alexa-smart-home` und wählen Sie **update to** mit der neuen Versionsnummer.
3. Starten Sie Node-RED neu, wenn Sie dazu aufgefordert werden. Die neue Version läuft nach dem Neustart.

Sobald Node-RED wieder verbunden ist, zeigt **Meine Geräte** die neue Version unter **Add-in**.
