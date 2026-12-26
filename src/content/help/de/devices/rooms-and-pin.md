---
title: Räume und PIN-Codes (Google)
summary: Schlagen Sie Google Home einen Raum vor, und lassen Sie Google eine PIN abfragen, bevor eine Tür entriegelt wird.
order: 4
source: 1
contexts: device-form
related: devices/types, start/connect-google
---

## Raumhinweis {#room}

**Raumhinweis für Google** im Geräteformular schlägt einen Raum vor, etwa *Küche*, wenn Google Home das Gerät hinzufügt. Sie können das Gerät in der Google Home App trotzdem in einen anderen Raum verschieben. Alexa verwendet diesen Hinweis nicht: Fügen Sie das Gerät stattdessen in der Alexa App einer Gruppe hinzu.

## PIN-Codes {#pin}

Schalten Sie **2FA für Google Home** ein und legen Sie eine PIN fest, damit Google danach fragt, bevor es einen Befehl an das Gerät ausführt. Ein Schloss, das Sie mit Google steuern, muss eine PIN haben.

- Google fragt nach Ihrem Sicherheitscode, und Sie sagen die PIN.
- Alexa verwendet diese PIN nicht. Richten Sie Sprachcodes für Schlösser in der Alexa App ein.
- Die PIN bleibt auf dieser Website: Sie wird weder an Google noch an Node-RED gesendet. Die Website prüft sie, wenn Google einen Befehl anfragt.
