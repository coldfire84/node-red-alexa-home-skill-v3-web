---
title: Schlösser, Szenen und Medien
summary: Verriegeln und entriegeln, Szenen starten und Fernseher und Receiver steuern.
order: 7
source: 1
related: devices/rooms-and-pin, devices/types, reference/messages
---

## Szenen {#scenes}

**Gerätetyp:** Aktivität/Szene. **Schnittstelle:** Szene. Ein Satz startet mehrere Dinge auf einmal.

```say
„Alexa, schalte Filmabend ein“
„Hey Google, aktiviere Filmabend“
```

```flow scenes
```

Der Befehl ist `Activate` mit `msg.payload` `"ON"`. Szenen haben keinen Status: Verbinden Sie sie nicht mit einem Status-Node.

## Schlösser {#locks}

**Gerätetyp:** Smartes Schloss. **Schnittstelle:** Schloss. Die Befehle sind `Lock` und `Unlock`, mit demselben Text in `msg.payload`. Melden Sie `{ "lock": "LOCKED" }` oder `"UNLOCKED"` als Status.

Google braucht für Schlösser eine PIN: siehe [Räume und PIN-Codes](/help/devices/rooms-and-pin). Schlösser sind nicht in jedem Alexa-Land verfügbar.

## Fernseher und Receiver {#media}

**Gerätetyp:** Multimedia oder Lautsprecher. Wählen Sie die Schnittstellen, die Ihr Gerät hat:

| Schnittstelle | msg.command | msg.payload |
|---|---|---|
| Eingang | `SelectInput` | `HDMI1` bis `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Kanal | `ChangeChannel` | die Nummer oder der Name, als Text: `"101"`, `"BBC 1"` |
| Wiedergabe | `Play`, `Pause`, `Stop`, `Next` und andere | dasselbe wie msg.command |
| Lautsprecher | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` oder `-10`, `"ON"` oder `"OFF"` |

Eingang, Kanal, Wiedergabe und Stummschaltung funktionieren nur mit Alexa; Google kann die Lautstärke einstellen und ändern.
