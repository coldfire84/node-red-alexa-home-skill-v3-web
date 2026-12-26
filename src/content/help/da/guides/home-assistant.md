---
title: Home Assistant
summary: Brug Alexa og Google Home med enheder, du allerede styrer i Home Assistant, via Node-RED og dets Home Assistant-noder.
order: 3
source: 1
related: guides/zigbee2mqtt, guides/mqtt-tasmota, state/report-state
---

Hvis dine enheder allerede virker i [Home Assistant](https://www.home-assistant.io/), kan Node-RED sende stemmekommandoer videre til dem. Node-RED sidder i midten: denne tjenestes node modtager en kommando, og en Home Assistant-node udfører den. Home Assistant forbinder sig ikke selv til denne tjeneste.

```note
Du tilføjer stadig hver enhed her under **Mine enheder** med det navn, du vil sige. Flowet kobler den enhed til en entitet i Home Assistant, for eksempel `light.lounge_lamp`.
```

## Det skal du bruge {#need}

- Node-RED med Home Assistant-noderne. Det nemmeste er Node-RED-tilføjelsen i Home Assistant, hvor forbindelsen til Home Assistant allerede er sat op. Hvis Node-RED kører et andet sted, så installer `node-red-contrib-home-assistant-websocket` fra paletten, og tilføj derefter din Home Assistant-adresse og et langtidsgyldigt adgangstoken i dens serverindstillinger.
- Noderne til denne tjeneste i det samme Node-RED: se [Installer Node-RED-noderne](/help/start/install-nodes).
- En enhed her for hver entitet, du vil styre. Denne vejledning bruger en enhed af typen Lys/pære med Tænd/sluk og Lysstyrke.

## Sådan virker flowet {#shape}

```diagram
voice | Du siger | "Hey Google, sæt [[device|Stuelampe]] til 40 procent"
workflow | Din enheds node | Sender msg.command SetBrightness og msg.payload 40
gear | En funktion | Vælger Home Assistant-handlingen og dens data
house | Action-node | Kalder light.turn_on på entiteten i Home Assistant
light-bulb | Events: state-node | Ser entiteten ændre sig og melder dens status tilbage
```

Flowet har to rækker. Den øverste række sender kommandoer til Home Assistant. Den nederste række holder øje med entiteten, så Alexa- og Google-appen også viser ændringer, der er foretaget i Home Assistant eller på kontakten.

## Noderne {#nodes}

- **alexa-smart-home-v3**: modtager kommandoerne til din enhed.
- **function** (Kommando til Home Assistant): gør hver kommando til `msg.payload` med `action` og `data`.
- **Action** (Home Assistant-noder): sæt **Entity** til dit lys, for eksempel `light.lounge_lamp`, og lad **Action** være tom: funktionen leverer den.
- **Events: state** (Home Assistant-noder): sæt **Entity** til det samme lys.
- **function** (Status fra Home Assistant): gør entitetens status til `power` og `brightness`.
- **alexa-smart-home-v3-state**: sender den status til Alexa og Google.

Den første funktion:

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

Den anden funktion. **Events: state**-noden lægger status, `on` eller `off`, i `msg.payload` og hele entiteten i `msg.data.new_state`; Home Assistant angiver lysstyrken fra 0 til 255:

```js
// The light changed in Home Assistant: tell Alexa and Google
const state = { power: msg.payload === 'on' ? 'ON' : 'OFF' };
const level = msg.data && msg.data.new_state && msg.data.new_state.attributes.brightness;
if (typeof level === 'number') state.brightness = Math.round(level / 2.55);
return { payload: { state }, acknowledge: true };
```

## Byg det {#build}

1. Placer en **alexa-smart-home-v3**-node, en **function**-node og en **Action**-node fra Home Assistant-afsnittet i paletten, og forbind dem i en række.
2. Placer under dem en **Events: state**-node, en **function**-node og en **alexa-smart-home-v3-state**-node, og forbind dem i en række.
3. Indsæt de to funktioner ovenfor i function-noderne.
4. Dobbeltklik på hver node til denne tjeneste, vælg din konto og din enhed, og vælg derefter **Done**. Vælg din server og dit lys i begge Home Assistant-noder.
5. Vælg **Deploy**. Under enhedens node ser du **connected**.

## Prøv det {#example}

Sig "Hey Google, sæt [[device|Stuelampe]] til 40 procent".

1. Enhedens node sender `msg.command` `SetBrightness` med `msg.payload` `40`.
2. Funktionen sender dette videre til **Action**-noden:

```json
{ "action": "light.turn_on", "data": { "brightness_pct": 40 } }
```

3. Home Assistant tænder lyset på 40 %, og dets status bliver `on` med en lysstyrke på 102.
4. **Events: state**-noden ser ændringen, og den anden funktion sender `{ "power": "ON", "brightness": 40 }` til status-noden. Alexa- og Google-appen viser lyset som tændt på 40 %.

```check
Sluk lyset i Home Assistant: inden for få sekunder viser Alexa- og Google-appen det som slukket. Hvis ikke, så tjek, at begge Home Assistant-noder bruger den samme entitet, og at **Rapportér status** er slået til for enheden her.
```

## Andre entiteter {#other}

Kontakter og stik bruger `switch.turn_on` og `switch.turn_off`; covers (persienner og gardiner) bruger `cover.set_cover_position` med `position`; klimaentiteter bruger `climate.set_temperature` med `temperature`. Home Assistant viser alle handlinger og deres data under **Udviklerværktøjer** og derefter **Handlinger**. Se [statusbeskeder](/help/reference/state-messages) for de navne, status-noden accepterer.
