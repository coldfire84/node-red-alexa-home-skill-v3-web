---
title: Home Assistant
summary: Bruk Alexa og Google Home med enheter du allerede styrer i Home Assistant, via Node-RED og Home Assistant-nodene.
order: 3
source: 1
related: guides/zigbee2mqtt, guides/mqtt-tasmota, state/report-state
---

Hvis enhetene dine allerede fungerer i [Home Assistant](https://www.home-assistant.io/), kan Node-RED sende talekommandoer videre til dem. Node-RED sitter i midten: noden for denne tjenesten mottar en kommando, og en Home Assistant-node utfører den. Home Assistant kobler seg ikke selv til denne tjenesten.

```note
Du legger fortsatt til hver enhet her under **Mine enheter**, med navnet du vil si. Flyten kobler den enheten til en entitet i Home Assistant, for eksempel `light.lounge_lamp`.
```

## Dette trenger du {#need}

- Node-RED med Home Assistant-nodene. Det enkleste er Node-RED-tillegget i Home Assistant, der tilkoblingen til Home Assistant allerede er satt opp. Hvis Node-RED kjører et annet sted, installerer du `node-red-contrib-home-assistant-websocket` fra paletten og legger deretter inn Home Assistant-adressen din og et langtidstilgangstoken i serverinnstillingene.
- Nodene for denne tjenesten i samme Node-RED: se [Installer Node-RED-nodene](/help/start/install-nodes).
- En enhet her for hver entitet du vil styre. Denne veiledningen bruker en enhet av typen Lys/pære med Strøm og Lysstyrke.

## Slik fungerer flyten {#shape}

```diagram
voice | Du sier | "Hey Google, sett [[device|Stuelampe]] til 40 prosent"
workflow | Noden for enheten din | Sender msg.command SetBrightness og msg.payload 40
gear | En funksjon | Velger handlingen i Home Assistant og dataene for den
house | Action-node | Kaller light.turn_on på entiteten i Home Assistant
light-bulb | Events: state-node | Ser at entiteten endres, og rapporterer statusen tilbake
```

Flyten har to rader. Den øverste raden sender kommandoer til Home Assistant. Den nederste raden følger med på entiteten, slik at Alexa- og Google-appen også viser endringer som gjøres i Home Assistant eller på bryteren.

## Nodene {#nodes}

- **alexa-smart-home-v3**: mottar kommandoene for enheten din.
- **function** (Kommando til Home Assistant): gjør hver kommando om til `msg.payload` med `action` og `data`.
- **Action** (Home Assistant-noder): sett **Entity** til lyset ditt, for eksempel `light.lounge_lamp`, og la **Action** stå tom: funksjonen fyller den inn.
- **Events: state** (Home Assistant-noder): sett **Entity** til det samme lyset.
- **function** (Status fra Home Assistant): gjør statusen til entiteten om til `power` og `brightness`.
- **alexa-smart-home-v3-state**: sender den statusen til Alexa og Google.

Den første funksjonen:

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

Den andre funksjonen. **Events: state**-noden legger statusen, `on` eller `off`, i `msg.payload`, og hele entiteten i `msg.data.new_state`; Home Assistant oppgir lysstyrken fra 0 til 255:

```js
// The light changed in Home Assistant: tell Alexa and Google
const state = { power: msg.payload === 'on' ? 'ON' : 'OFF' };
const level = msg.data && msg.data.new_state && msg.data.new_state.attributes.brightness;
if (typeof level === 'number') state.brightness = Math.round(level / 2.55);
return { payload: { state }, acknowledge: true };
```

## Bygg den {#build}

1. Plasser en **alexa-smart-home-v3**-node, en **function**-node og en **Action**-node fra Home Assistant-delen av paletten, og koble dem sammen i en rad.
2. Plasser en **Events: state**-node, en **function**-node og en **alexa-smart-home-v3-state**-node under dem, og koble dem sammen i en rad.
3. Lim inn de to funksjonene ovenfor i function-nodene.
4. Dobbeltklikk på hver node for denne tjenesten, velg kontoen din og enheten din, og velg deretter **Done**. Velg serveren din og lyset ditt i begge Home Assistant-nodene.
5. Velg **Deploy**. Under noden for enheten ser du **connected**.

## Prøv den {#example}

Si "Hey Google, sett [[device|Stuelampe]] til 40 prosent".

1. Noden for enheten sender `msg.command` `SetBrightness` med `msg.payload` `40`.
2. Funksjonen sender dette videre til **Action**-noden:

```json
{ "action": "light.turn_on", "data": { "brightness_pct": 40 } }
```

3. Home Assistant slår på lyset med 40 %, og statusen blir `on` med en lysstyrke på 102.
4. **Events: state**-noden ser endringen, og den andre funksjonen sender `{ "power": "ON", "brightness": 40 }` til statusnoden. Alexa- og Google-appen viser at lyset er på med 40 %.

```check
Slå av lyset i Home Assistant: i løpet av noen sekunder viser Alexa- og Google-appen at det er av. Hvis ikke, kontrollerer du at begge Home Assistant-nodene bruker samme entitet, og at **Rapporter status** er slått på for enheten her.
```

## Andre entiteter {#other}

Brytere og plugger bruker `switch.turn_on` og `switch.turn_off`; covers (persienner og gardiner) bruker `cover.set_cover_position` med `position`; klimaentiteter bruker `climate.set_temperature` med `temperature`. Home Assistant viser alle handlinger og dataene deres under **Utviklerverktøy** og deretter **Handlinger**. Se [statusmeldinger](/help/reference/state-messages) for navnene statusnoden godtar.
