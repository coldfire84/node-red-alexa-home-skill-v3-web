---
title: Home Assistant
summary: Nutzen Sie Alexa und Google Home mit Geräten, die Sie bereits in Home Assistant steuern, über Node-RED und seine Home-Assistant-Nodes.
order: 3
source: 1
related: guides/zigbee2mqtt, guides/mqtt-tasmota, state/report-state
---

Wenn Ihre Geräte bereits in [Home Assistant](https://www.home-assistant.io/) funktionieren, kann Node-RED Sprachbefehle an sie weitergeben. Node-RED sitzt in der Mitte: Der Node dieses Dienstes empfängt einen Befehl, und ein Home-Assistant-Node führt ihn aus. Home Assistant selbst verbindet sich nicht mit diesem Dienst.

```note
Sie legen trotzdem jedes Gerät hier unter **Meine Geräte** an, mit dem Namen, den Sie sagen werden. Der Flow verbindet dieses Gerät mit einer Entität in Home Assistant, zum Beispiel `light.lounge_lamp`.
```

## Was Sie brauchen {#need}

- Node-RED mit den Home-Assistant-Nodes. Am einfachsten ist das Node-RED-Add-on in Home Assistant, bei dem die Verbindung zu Home Assistant bereits eingerichtet ist. Läuft Node-RED woanders, installieren Sie `node-red-contrib-home-assistant-websocket` über die Palette und tragen dann in den Servereinstellungen Ihre Home-Assistant-Adresse und einen langlebigen Zugriffstoken ein.
- Die Nodes dieses Dienstes im selben Node-RED: siehe [Node-RED-Nodes installieren](/help/start/install-nodes).
- Hier ein Gerät für jede Entität, die Sie steuern möchten. Diese Anleitung verwendet ein Gerät vom Typ Licht/Glühbirne mit Ein/Aus und Helligkeit.

## So funktioniert der Flow {#shape}

```diagram
voice | Sie sprechen | „Hey Google, stelle [[device|Wohnzimmerlampe]] auf 40 Prozent“
workflow | Der Node Ihres Geräts | Sendet msg.command SetBrightness und msg.payload 40
gear | Eine Funktion | Wählt die Home-Assistant-Aktion und ihre Daten
house | Action-Node | Ruft light.turn_on für die Entität in Home Assistant auf
light-bulb | Events: state-Node | Bemerkt die Änderung der Entität und meldet ihren Status zurück
```

Der Flow hat zwei Reihen. Die obere Reihe bringt Befehle zu Home Assistant. Die untere Reihe beobachtet die Entität, damit die Alexa und Google Apps auch Änderungen anzeigen, die in Home Assistant oder am Schalter vorgenommen werden.

## Die Nodes {#nodes}

- **alexa-smart-home-v3**: empfängt die Befehle für Ihr Gerät.
- **function** (Befehl an Home Assistant): macht aus jedem Befehl ein `msg.payload` mit `action` und `data`.
- **Action** (Home-Assistant-Nodes): Setzen Sie **Entity** auf Ihr Licht, zum Beispiel `light.lounge_lamp`, und lassen Sie **Action** leer: Die Funktion liefert sie.
- **Events: state** (Home-Assistant-Nodes): Setzen Sie **Entity** auf dasselbe Licht.
- **function** (Status von Home Assistant): macht aus dem Status der Entität `power` und `brightness`.
- **alexa-smart-home-v3-state**: sendet diesen Status an Alexa und Google.

Die erste Funktion:

```js
// Turns commands into Home Assistant actions for a light
switch (msg.command) {
  case 'TurnOn':
    return { payload: { action: 'light.turn_on' } };
  case 'TurnOff':
    return { payload: { action: 'light.turn_off' } };
  case 'SetBrightness':
    return { payload: { action: 'light.turn_on', data: { brightness_pct: msg.payload } } };
  case 'AdjustBrightness':
    // Alexa only: "brighter" or "dim"
    return { payload: { action: 'light.turn_on', data: { brightness_step_pct: msg.payload } } };
}
return null;
```

Die zweite Funktion. Der **Events: state**-Node legt den Status, `on` oder `off`, in `msg.payload` ab und die ganze Entität in `msg.data.new_state`; Home Assistant gibt die Helligkeit von 0 bis 255 an:

```js
// The light changed in Home Assistant: tell Alexa and Google
const state = { power: msg.payload === 'on' ? 'ON' : 'OFF' };
const level = msg.data && msg.data.new_state && msg.data.new_state.attributes.brightness;
if (typeof level === 'number') state.brightness = Math.round(level / 2.55);
return { payload: { state }, acknowledge: true };
```

## Aufbauen {#build}

1. Setzen Sie einen **alexa-smart-home-v3**-Node, einen **function**-Node und einen **Action**-Node aus dem Home-Assistant-Bereich der Palette in Ihren Arbeitsbereich und verbinden Sie sie in einer Reihe.
2. Setzen Sie darunter einen **Events: state**-Node, einen **function**-Node und einen **alexa-smart-home-v3-state**-Node und verbinden Sie sie in einer Reihe.
3. Fügen Sie die beiden Funktionen oben in die function-Nodes ein.
4. Doppelklicken Sie auf jeden Node dieses Dienstes, wählen Sie Ihr Konto und Ihr Gerät und dann **Done**. Wählen Sie in beiden Home-Assistant-Nodes Ihren Server und Ihr Licht.
5. Wählen Sie **Deploy**. Unter dem Node des Geräts sehen Sie **connected**.

## Ausprobieren {#example}

Sagen Sie „Hey Google, stelle [[device|Wohnzimmerlampe]] auf 40 Prozent“.

1. Der Node des Geräts sendet `msg.command` `SetBrightness` mit `msg.payload` `40`.
2. Die Funktion gibt Folgendes an den **Action**-Node weiter:

```json
{ "action": "light.turn_on", "data": { "brightness_pct": 40 } }
```

3. Home Assistant schaltet das Licht mit 40 % ein, und sein Status wird `on` mit einer Helligkeit von 102.
4. Der **Events: state**-Node bemerkt die Änderung, und die zweite Funktion sendet `{ "power": "ON", "brightness": 40 }` an den Status-Node. Die Alexa und Google Apps zeigen das Licht als eingeschaltet mit 40 % an.

```check
Schalten Sie das Licht in Home Assistant aus: Innerhalb weniger Sekunden zeigen die Alexa und Google Apps es als ausgeschaltet an. Wenn nicht, prüfen Sie, ob beide Home-Assistant-Nodes dieselbe Entität verwenden und ob **Status melden** für das Gerät hier eingeschaltet ist.
```

## Andere Entitäten {#other}

Schalter und Steckdosen verwenden `switch.turn_on` und `switch.turn_off`; Abdeckungen (Jalousien und Rollos) verwenden `cover.set_cover_position` mit `position`; Klima-Entitäten verwenden `climate.set_temperature` mit `temperature`. Home Assistant listet jede Aktion und ihre Daten unter **Entwicklerwerkzeuge** und dann **Aktionen** auf. Unter [Statusnachrichten](/help/reference/state-messages) finden Sie die Namen, die der Status-Node akzeptiert.
