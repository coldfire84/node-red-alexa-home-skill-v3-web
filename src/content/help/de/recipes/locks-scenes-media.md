---
title: Schlösser, Szenen und Medien
summary: Verriegeln und entriegeln, Szenen starten und Fernseher und Receiver steuern.
order: 7
source: 4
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

Der Befehl ist `Activate` mit `msg.payload` `"ON"`. Szenen haben keinen Status: Ein Status-Node ignoriert sie.

### Eine Szene ausschalten {#scene-off}

Setzen Sie bei Aktivität/Szene das Häkchen bei **Kann ausgeschaltet werden**. Dann kann man Alexa oder Google sagen, dass die Szene ausgeschaltet werden soll. Ihr Flow erhält dann `Deactivate` mit `msg.payload` `"OFF"`. Ihr Flow entscheidet, was Ausschalten bedeutet, etwa das Licht wieder so einzustellen, wie es war. Dafür ist Version 0.5.0 der Node-RED-Nodes nötig.

## Schlösser {#locks}

**Gerätetyp:** Smartes Schloss. **Schnittstelle:** Schloss. Die Befehle sind `Lock` und `Unlock`, mit demselben Text in `msg.payload`. Melden Sie `{ "lock": "LOCKED" }` oder `"UNLOCKED"` als Status.

Google braucht für Schlösser eine PIN: siehe [Räume und PIN-Codes](/help/devices/rooms-and-pin). Schlösser sind nicht in jedem Alexa-Land verfügbar.

## Fernseher und Receiver {#media}

**Gerätetyp:** Multimedia oder Lautsprecher. Wählen Sie die Schnittstellen, die Ihr Gerät hat:

| Schnittstelle | msg.command | msg.payload |
|---|---|---|
| Eingang | `SelectInput` | `HDMI1` bis `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Kanal | `ChangeChannel`, `SkipChannels` | die Nummer oder der Name, als Text: `"101"`, `"BBC 1"`; bei `SkipChannels`, um wie viele Kanäle gewechselt wird: `1`, `-1` |
| Wiedergabe | `Play`, `Pause`, `Stop`, `Next` und andere | dasselbe wie msg.command |
| Lautsprecher | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` oder `-10`, `"ON"` oder `"OFF"` |

Eingang, Kanal, Lautstärke und Stummschaltung funktionieren mit Alexa und Google. Google wechselt Kanäle nach Nummer. Wiedergabe funktioniert nur mit Alexa.

Lautsprecher (einfach) hat kein `SetVolume`. Alexa und Google machen ihn in Stufen lauter oder leiser. Google schaltet ihn auch stumm, mit Version 0.5.0 der Node-RED-Nodes.

### Eingänge {#inputs}

| Sie sagen | msg.payload |
|---|---|
| „HDMI 1“ bis „HDMI 4“ | `HDMI1` bis `HDMI4` |
| „Phono“ (Google auch „record player“) | `phono` |
| „Aux 1“ (Google auch „audio 1“) | `audio1` |
| „Aux 2“ (Google auch „audio 2“) | `audio2` |
| „Media player“ (Google auch „Chromecast“) | `chromecast` |

Google erhält diese Namen nur auf Englisch. Melden Sie den Eingang als Status mit demselben Wert, etwa `{ "input": "HDMI1" }`.
