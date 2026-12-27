---
title: Home Assistant
summary: Izmantojiet Alexa un Google Home ar ierīcēm, kuras jau vadāt Home Assistant, ar Node-RED un tā Home Assistant mezglu palīdzību.
order: 3
source: 1
related: guides/zigbee2mqtt, guides/mqtt-tasmota, state/report-state
---

Ja jūsu ierīces jau darbojas [Home Assistant](https://www.home-assistant.io/), Node-RED var nodot tām balss komandas. Node-RED atrodas pa vidu: šī pakalpojuma mezgls saņem komandu, un Home Assistant mezgls to izpilda. Pats Home Assistant ar šo pakalpojumu nesavienojas.

```note
Katru ierīci joprojām pievienojat šeit, lapā **Manas ierīces**, ar nosaukumu, ko teiksiet. Plūsma sasaista šo ierīci ar Home Assistant entītiju, piemēram, `light.lounge_lamp`.
```

## Kas jums vajadzīgs {#need}

- Node-RED ar Home Assistant mezgliem. Vienkāršākais veids ir Node-RED papildinājums Home Assistant, kurā savienojums ar Home Assistant jau ir iestatīts. Ja Node-RED darbojas citur, instalējiet no paletes `node-red-contrib-home-assistant-websocket` un tā servera iestatījumos pievienojiet savu Home Assistant adresi un ilgtermiņa piekļuves marķieri.
- Šī pakalpojuma mezgli tajā pašā Node-RED: skatiet [Instalējiet Node-RED mezglus](/help/start/install-nodes).
- Ierīce šeit katrai entītijai, ko vēlaties vadīt. Šajā pamācībā izmantota Gaisma/ spuldze ar barošanu un spilgtumu.

## Kā darbojas plūsma {#shape}

```diagram
voice | Jūs sakāt | "Hey Google, set [[device|Lounge Lamp]] to 40 percent"
workflow | Jūsu ierīces mezgls | Nosūta msg.command SetBrightness un msg.payload 40
gear | Funkcija | Izvēlas Home Assistant darbību un tās datus
house | Action mezgls | Izsauc light.turn_on entītijai Home Assistant
light-bulb | Events: state mezgls | Pamana entītijas izmaiņas un ziņo atpakaļ tās stāvokli
```

Plūsmai ir divas rindas. Augšējā rinda nogādā komandas uz Home Assistant. Apakšējā rinda vēro entītiju, tāpēc Alexa un Google lietotnes parāda arī izmaiņas, kas veiktas Home Assistant vai ar slēdzi.

## Mezgli {#nodes}

- **alexa-smart-home-v3**: saņem jūsu ierīces komandas.
- **function** (Command to Home Assistant): pārvērš katru komandu par `msg.payload` ar `action` un `data`.
- **Action** (Home Assistant mezgli): laukā **Entity** iestatiet savu gaismu, piemēram, `light.lounge_lamp`, un lauku **Action** atstājiet tukšu: to norāda funkcija.
- **Events: state** (Home Assistant mezgli): laukā **Entity** iestatiet to pašu gaismu.
- **function** (State from Home Assistant): pārvērš entītijas stāvokli par `power` un `brightness`.
- **alexa-smart-home-v3-state**: nosūta šo stāvokli uz Alexa un Google.

Pirmā funkcija:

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

Otrā funkcija. Mezgls **Events: state** ieliek stāvokli, `on` vai `off`, laukā `msg.payload`, bet visu entītiju laukā `msg.data.new_state`; Home Assistant norāda spilgtumu no 0 līdz 255:

```js
// The light changed in Home Assistant: tell Alexa and Google
const state = { power: msg.payload === 'on' ? 'ON' : 'OFF' };
const level = msg.data && msg.data.new_state && msg.data.new_state.attributes.brightness;
if (typeof level === 'number') state.brightness = Math.round(level / 2.55);
return { payload: { state }, acknowledge: true };
```

## Izveidojiet to {#build}

1. Novietojiet mezglu **alexa-smart-home-v3**, mezglu **function** un mezglu **Action** no paletes Home Assistant sadaļas un savienojiet tos rindā.
2. Zem tiem novietojiet mezglu **Events: state**, mezglu **function** un mezglu **alexa-smart-home-v3-state** un savienojiet tos rindā.
3. Ielīmējiet abas iepriekš redzamās funkcijas funkciju mezglos.
4. Veiciet dubultklikšķi uz katra šī pakalpojuma mezgla, izvēlieties savu kontu un ierīci, pēc tam izvēlieties **Done**. Abos Home Assistant mezglos izvēlieties savu serveri un gaismu.
5. Izvēlieties **Deploy**. Zem ierīces mezgla redzams **connected**.

## Izmēģiniet {#example}

Sakiet "Hey Google, set [[device|Lounge Lamp]] to 40 percent".

1. Ierīces mezgls nosūta `msg.command` `SetBrightness` ar `msg.payload` `40`.
2. Funkcija nodod mezglam **Action** šo:

```json
{ "action": "light.turn_on", "data": { "brightness_pct": 40 } }
```

3. Home Assistant ieslēdz gaismu ar 40% spilgtumu, un tās stāvoklis kļūst `on` ar spilgtumu 102.
4. Mezgls **Events: state** pamana izmaiņas, un otrā funkcija nosūta stāvokļa mezglam `{ "power": "ON", "brightness": 40 }`. Alexa un Google lietotnes parāda, ka gaisma ir ieslēgta ar 40%.

```check
Izslēdziet gaismu Home Assistant: dažu sekunžu laikā Alexa un Google lietotnes to parāda kā izslēgtu. Ja tā nenotiek, pārbaudiet, vai abi Home Assistant mezgli izmanto vienu un to pašu entītiju un vai šeit ierīcei ir ieslēgts **Ziņot stāvokli**.
```

## Citas entītijas {#other}

Slēdži un kontaktdakšas izmanto `switch.turn_on` un `switch.turn_off`; pārsegi (žalūzijas) izmanto `cover.set_cover_position` ar `position`; klimata entītijas izmanto `climate.set_temperature` ar `temperature`. Home Assistant visas darbības un to datus uzskaita sadaļā **Developer tools**, pēc tam **Actions**. Nosaukumus, ko pieņem stāvokļa mezgls, skatiet [stāvokļa ziņojumos](/help/reference/state-messages).
