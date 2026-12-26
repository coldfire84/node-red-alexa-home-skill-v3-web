---
title: Home Assistant
summary: Käytä Alexaa ja Google Homea laitteiden kanssa, joita jo ohjaat Home Assistantissa, Node-REDin ja sen Home Assistant -solmujen avulla.
order: 3
source: 1
related: guides/zigbee2mqtt, guides/mqtt-tasmota, state/report-state
---

Jos laitteesi toimivat jo [Home Assistantissa](https://www.home-assistant.io/), Node-RED voi välittää äänikomennot niille. Node-RED on välissä: tämän palvelun solmu vastaanottaa komennon, ja Home Assistant -solmu toteuttaa sen. Home Assistant itse ei ota yhteyttä tähän palveluun.

```note
Lisäät edelleen jokaisen laitteen täällä kohdassa **Omat laitteet** sillä nimellä, jonka sanot. Työnkulku yhdistää laitteen Home Assistantin entiteettiin, esimerkiksi `light.lounge_lamp`.
```

## Mitä tarvitset {#need}

- Node-RED ja Home Assistant -solmut. Helpoin tapa on Home Assistantin Node-RED-lisäosa, jossa yhteys Home Assistantiin on valmiiksi määritetty. Jos Node-RED toimii muualla, asenna paletista `node-red-contrib-home-assistant-websocket` ja lisää sen palvelinasetuksiin Home Assistantin osoite ja pitkäikäinen käyttötunnus (long-lived access token).
- Tämän palvelun solmut samassa Node-REDissä: katso [Asenna Node-RED-solmut](/help/start/install-nodes).
- Täällä oleva laite jokaista ohjattavaa entiteettiä kohden. Tässä oppaassa käytetään laitetta Valo / lamppu, jolla on Virta ja Kirkkaus.

## Näin työnkulku toimii {#shape}

```diagram
voice | Sinä puhut | "Hey Google, set [[device|Olohuoneen lamppu]] to 40 percent"
workflow | Laitteesi solmu | Lähettää msg.command SetBrightness ja msg.payload 40
gear | Funktio | Valitsee Home Assistantin toiminnon ja sen tiedot
house | Action-solmu | Kutsuu light.turn_on-toimintoa Home Assistantin entiteetille
light-bulb | Events: state -solmu | Huomaa entiteetin muutoksen ja raportoi sen tilan takaisin
```

Työnkulussa on kaksi riviä. Ylärivi vie komennot Home Assistantiin. Alarivi seuraa entiteettiä, joten Alexa- ja Google-sovellukset näyttävät myös Home Assistantissa tai kytkimestä tehdyt muutokset.

## Solmut {#nodes}

- **alexa-smart-home-v3**: vastaanottaa laitteesi komennot.
- **function** (Komento Home Assistantille): muuttaa jokaisen komennon `msg.payload`-arvoksi, jossa on `action` ja `data`.
- **Action** (Home Assistant -solmut): aseta **Entity**-kenttään valosi, esimerkiksi `light.lounge_lamp`, ja jätä **Action** tyhjäksi: funktio antaa sen.
- **Events: state** (Home Assistant -solmut): aseta **Entity**-kenttään sama valo.
- **function** (Tila Home Assistantista): muuttaa entiteetin tilan arvoiksi `power` ja `brightness`.
- **alexa-smart-home-v3-state**: lähettää tilan Alexalle ja Googlelle.

Ensimmäinen funktio:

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

Toinen funktio. **Events: state** -solmu laittaa tilan, `on` tai `off`, kenttään `msg.payload` ja koko entiteetin kenttään `msg.data.new_state`; Home Assistant antaa kirkkauden asteikolla 0–255:

```js
// The light changed in Home Assistant: tell Alexa and Google
const state = { power: msg.payload === 'on' ? 'ON' : 'OFF' };
const level = msg.data && msg.data.new_state && msg.data.new_state.attributes.brightness;
if (typeof level === 'number') state.brightness = Math.round(level / 2.55);
return { payload: { state }, acknowledge: true };
```

## Rakenna se {#build}

1. Sijoita **alexa-smart-home-v3**-solmu, **function**-solmu ja paletin Home Assistant -osion **Action**-solmu ja yhdistä ne riviin.
2. Sijoita niiden alle **Events: state** -solmu, **function**-solmu ja **alexa-smart-home-v3-state**-solmu ja yhdistä ne riviin.
3. Liitä yllä olevat kaksi funktiota function-solmuihin.
4. Kaksoisnapsauta kutakin tämän palvelun solmua, valitse tilisi ja laitteesi ja valitse sitten **Done**. Valitse kummassakin Home Assistant -solmussa palvelimesi ja valosi.
5. Valitse **Deploy**. Laitteen solmun alla näkyy **connected**.

## Kokeile {#example}

Sano "Hey Google, set [[device|Olohuoneen lamppu]] to 40 percent".

1. Laitteen solmu lähettää `msg.command`-arvon `SetBrightness` ja `msg.payload`-arvon `40`.
2. Funktio välittää tämän **Action**-solmulle:

```json
{ "action": "light.turn_on", "data": { "brightness_pct": 40 } }
```

3. Home Assistant sytyttää valon 40 %:n kirkkauteen, ja sen tilaksi tulee `on` kirkkaudella 102.
4. **Events: state** -solmu huomaa muutoksen, ja toinen funktio lähettää tilasolmulle `{ "power": "ON", "brightness": 40 }`. Alexa- ja Google-sovellukset näyttävät valon päällä 40 %:n kirkkaudella.

```check
Sammuta valo Home Assistantissa: muutaman sekunnin kuluttua Alexa- ja Google-sovellukset näyttävät sen sammuneena. Jos näin ei käy, tarkista, että molemmat Home Assistant -solmut käyttävät samaa entiteettiä ja että **Raportoi tila** on laitteella käytössä täällä.
```

## Muut entiteetit {#other}

Kytkimet ja pistokkeet käyttävät toimintoja `switch.turn_on` ja `switch.turn_off`; kaihtimet (cover) käyttävät toimintoa `cover.set_cover_position` ja arvoa `position`; ilmastointientiteetit (climate) käyttävät toimintoa `climate.set_temperature` ja arvoa `temperature`. Home Assistant luettelee kaikki toiminnot ja niiden tiedot kohdassa **Kehittäjätyökalut** ja sitten **Toiminnot**. Katso [tilaviestit](/help/reference/state-messages), niin näet nimet, jotka tilasolmu hyväksyy.
