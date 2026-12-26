---
title: Home Assistant
summary: Använd Alexa och Google Home med enheter som du redan styr i Home Assistant, via Node-RED och dess Home Assistant-noder.
order: 3
source: 1
related: guides/zigbee2mqtt, guides/mqtt-tasmota, state/report-state
---

Om dina enheter redan fungerar i [Home Assistant](https://www.home-assistant.io/) kan Node-RED skicka röstkommandon vidare till dem. Node-RED sitter i mitten: den här tjänstens nod tar emot ett kommando och en Home Assistant-nod utför det. Home Assistant ansluter inte själv till den här tjänsten.

```note
Du lägger fortfarande till varje enhet under **Mina enheter** här, med det namn du kommer att säga. Flödet kopplar den enheten till en entitet i Home Assistant, till exempel `light.lounge_lamp`.
```

## Det här behöver du {#need}

- Node-RED med Home Assistant-noderna. Det enklaste är Node-RED-tillägget i Home Assistant, där anslutningen till Home Assistant redan är konfigurerad. Om Node-RED körs någon annanstans installerar du `node-red-contrib-home-assistant-websocket` från paletten och anger sedan adressen till din Home Assistant och en långlivad åtkomsttoken i dess serverinställningar.
- Den här tjänstens noder i samma Node-RED: se [Installera Node-RED-noderna](/help/start/install-nodes).
- En enhet här för varje entitet du vill styra. Den här guiden använder en enhet av typen Lampa/glödlampa med Ström och Ljusstyrka.

## Så fungerar flödet {#shape}

```diagram
voice | Du säger | "Hey Google, ställ in [[device|Vardagsrumslampa]] på 40 procent"
workflow | Din enhets nod | Skickar msg.command SetBrightness och msg.payload 40
gear | En function | Väljer åtgärden i Home Assistant och dess data
house | Action-noden | Anropar light.turn_on på entiteten i Home Assistant
light-bulb | Events: state-noden | Ser att entiteten ändras och rapporterar tillbaka dess status
```

Flödet har två rader. Den övre raden skickar kommandon till Home Assistant. Den nedre raden bevakar entiteten, så att Alexa- och Google-apparna också visar ändringar som görs i Home Assistant eller med strömbrytaren.

## Noderna {#nodes}

- **alexa-smart-home-v3**: tar emot kommandona för din enhet.
- **function** (Kommando till Home Assistant): gör om varje kommando till `msg.payload` med `action` och `data`.
- **Action** (Home Assistant-noderna): ställ in **Entity** på din lampa, till exempel `light.lounge_lamp`, och lämna **Action** tomt: det fyller funktionen i.
- **Events: state** (Home Assistant-noderna): ställ in **Entity** på samma lampa.
- **function** (Status från Home Assistant): gör om entitetens status till `power` och `brightness`.
- **alexa-smart-home-v3-state**: skickar den statusen till Alexa och Google.

Den första funktionen:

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

Den andra funktionen. **Events: state**-noden lägger statusen, `on` eller `off`, i `msg.payload` och hela entiteten i `msg.data.new_state`. Home Assistant anger ljusstyrkan från 0 till 255:

```js
// The light changed in Home Assistant: tell Alexa and Google
const state = { power: msg.payload === 'on' ? 'ON' : 'OFF' };
const level = msg.data && msg.data.new_state && msg.data.new_state.attributes.brightness;
if (typeof level === 'number') state.brightness = Math.round(level / 2.55);
return { payload: { state }, acknowledge: true };
```

## Bygg det {#build}

1. Placera en **alexa-smart-home-v3**-nod, en **function**-nod och en **Action**-nod från Home Assistant-avsnittet i paletten, och koppla ihop dem i en rad.
2. Placera under dem en **Events: state**-nod, en **function**-nod och en **alexa-smart-home-v3-state**-nod, och koppla ihop dem i en rad.
3. Klistra in de två funktionerna ovan i function-noderna.
4. Dubbelklicka på var och en av den här tjänstens noder, välj ditt konto och din enhet och välj sedan **Done**. Välj din server och din lampa i båda Home Assistant-noderna.
5. Välj **Deploy**. Under enhetens nod ser du **connected**.

## Prova det {#example}

Säg "Hey Google, ställ in [[device|Vardagsrumslampa]] på 40 procent".

1. Enhetens nod skickar `msg.command` `SetBrightness` med `msg.payload` `40`.
2. Funktionen skickar det här till **Action**-noden:

```json
{ "action": "light.turn_on", "data": { "brightness_pct": 40 } }
```

3. Home Assistant tänder lampan på 40 %, och dess status blir `on` med ljusstyrkan 102.
4. **Events: state**-noden ser ändringen, och den andra funktionen skickar `{ "power": "ON", "brightness": 40 }` till statusnoden. Alexa- och Google-apparna visar att lampan är på med 40 %.

```check
Släck lampan i Home Assistant: inom några sekunder visar Alexa- och Google-apparna att den är av. Om de inte gör det, kontrollera att båda Home Assistant-noderna använder samma entitet och att **Rapportera status** är påslaget för enheten här.
```

## Andra entiteter {#other}

Strömbrytare och kontakter använder `switch.turn_on` och `switch.turn_off`; covers (persienner och rullgardiner) använder `cover.set_cover_position` med `position`; climate-entiteter använder `climate.set_temperature` med `temperature`. Home Assistant listar varje åtgärd och dess data under **Utvecklarverktyg** och sedan **Åtgärder**. Se [statusmeddelanden](/help/reference/state-messages) för de namn som statusnoden accepterar.
