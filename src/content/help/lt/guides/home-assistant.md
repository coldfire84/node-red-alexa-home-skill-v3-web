---
title: Home Assistant
summary: Naudokite Alexa ir Google Home su įrenginiais, kuriuos jau valdote Home Assistant, per Node-RED ir jo Home Assistant mazgus.
order: 3
source: 1
related: guides/zigbee2mqtt, guides/mqtt-tasmota, state/report-state
---

Jei jūsų įrenginiai jau veikia [Home Assistant](https://www.home-assistant.io/), Node-RED gali perduoti jiems balso komandas. Node-RED yra per vidurį: šios paslaugos mazgas gauna komandą, o Home Assistant mazgas ją įvykdo. Pats Home Assistant prie šios paslaugos nesijungia.

```note
Kiekvieną įrenginį vis tiek pridedate čia, puslapyje **Mano įrenginiai**, su pavadinimu, kurį sakysite. Srautas susieja tą įrenginį su Home Assistant objektu, pavyzdžiui, `light.lounge_lamp`.
```

## Ko jums reikia {#need}

- Node-RED su Home Assistant mazgais. Paprasčiausia naudoti Node-RED priedą Home Assistant, kuriame ryšys su Home Assistant jau nustatytas. Jei Node-RED veikia kitur, iš paletės įdiekite `node-red-contrib-home-assistant-websocket`, tada jo serverio nustatymuose įrašykite savo Home Assistant adresą ir ilgalaikį prieigos raktą.
- Šios paslaugos mazgai tame pačiame Node-RED: žr. [Įdiekite Node-RED mazgus](/help/start/install-nodes).
- Įrenginys čia kiekvienam objektui, kurį norite valdyti. Šiame vadove naudojamas Šviestuvas / lemputė su maitinimu ir ryškumu.

## Kaip veikia srautas {#shape}

```diagram
voice | Jūs sakote | „Hey Google, set [[device|Lounge Lamp]] to 40 percent“
workflow | Jūsų įrenginio mazgas | Siunčia msg.command SetBrightness ir msg.payload 40
gear | Funkcija | Parenka Home Assistant veiksmą ir jo duomenis
house | Action mazgas | Iškviečia light.turn_on objektui Home Assistant
light-bulb | Events: state mazgas | Pastebi objekto pokytį ir praneša jo būseną atgal
```

Srautą sudaro dvi eilės. Viršutinė eilė neša komandas į Home Assistant. Apatinė eilė stebi objektą, todėl Alexa ir Google programėlės rodo ir pakeitimus, padarytus Home Assistant ar jungikliu.

## Mazgai {#nodes}

- **alexa-smart-home-v3**: gauna jūsų įrenginio komandas.
- **function** (Command to Home Assistant): kiekvieną komandą paverčia `msg.payload` su `action` ir `data`.
- **Action** (Home Assistant mazgai): lauke **Entity** nurodykite savo šviestuvą, pavyzdžiui, `light.lounge_lamp`, o lauką **Action** palikite tuščią: jį pateikia funkcija.
- **Events: state** (Home Assistant mazgai): lauke **Entity** nurodykite tą patį šviestuvą.
- **function** (State from Home Assistant): objekto būseną paverčia `power` ir `brightness`.
- **alexa-smart-home-v3-state**: siunčia tą būseną į Alexa ir Google.

Pirmoji funkcija:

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

Antroji funkcija. Mazgas **Events: state** būseną, `on` arba `off`, įrašo į `msg.payload`, o visą objektą – į `msg.data.new_state`; Home Assistant ryškumą pateikia nuo 0 iki 255:

```js
// The light changed in Home Assistant: tell Alexa and Google
const state = { power: msg.payload === 'on' ? 'ON' : 'OFF' };
const level = msg.data && msg.data.new_state && msg.data.new_state.attributes.brightness;
if (typeof level === 'number') state.brightness = Math.round(level / 2.55);
return { payload: { state }, acknowledge: true };
```

## Sukurkite {#build}

1. Padėkite mazgą **alexa-smart-home-v3**, mazgą **function** ir mazgą **Action** iš paletės Home Assistant skyriaus ir sujunkite juos į eilę.
2. Po jais padėkite mazgą **Events: state**, mazgą **function** ir mazgą **alexa-smart-home-v3-state** ir sujunkite juos į eilę.
3. Abi aukščiau pateiktas funkcijas įklijuokite į funkcijų mazgus.
4. Dukart spustelėkite kiekvieną šios paslaugos mazgą, pasirinkite savo paskyrą ir įrenginį, tada pasirinkite **Done**. Abiejuose Home Assistant mazguose pasirinkite savo serverį ir šviestuvą.
5. Pasirinkite **Deploy**. Po įrenginio mazgu matysite **connected**.

## Išbandykite {#example}

Pasakykite „Hey Google, set [[device|Lounge Lamp]] to 40 percent“.

1. Įrenginio mazgas siunčia `msg.command` `SetBrightness` su `msg.payload` `40`.
2. Funkcija mazgui **Action** perduoda tai:

```json
{ "action": "light.turn_on", "data": { "brightness_pct": 40 } }
```

3. Home Assistant įjungia šviestuvą 40 % ryškumu, o jo būsena tampa `on` su ryškumu 102.
4. Mazgas **Events: state** pastebi pokytį, o antroji funkcija būsenos mazgui siunčia `{ "power": "ON", "brightness": 40 }`. Alexa ir Google programėlės rodo, kad šviestuvas įjungtas 40 %.

```check
Išjunkite šviestuvą Home Assistant: per kelias sekundes Alexa ir Google programėlės parodys jį kaip išjungtą. Jei taip neįvyksta, patikrinkite, ar abu Home Assistant mazgai naudoja tą patį objektą ir ar čia įrenginiui įjungta **Pranešti būseną**.
```

## Kiti objektai {#other}

Jungikliai ir kištukai naudoja `switch.turn_on` ir `switch.turn_off`; uždangos (žaliuzės) naudoja `cover.set_cover_position` su `position`; klimato objektai naudoja `climate.set_temperature` su `temperature`. Home Assistant visus veiksmus ir jų duomenis pateikia skiltyje **Developer tools**, tada **Actions**. Pavadinimus, kuriuos priima būsenos mazgas, rasite [būsenos pranešimuose](/help/reference/state-messages).
