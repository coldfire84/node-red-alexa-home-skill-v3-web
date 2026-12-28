---
title: Zigbee2MQTT
summary: Izmantojiet Alexa un Google Home ar Zigbee ierīcēm, kuras darbināt ar Zigbee2MQTT, izmantojot Node-RED MQTT mezglus.
order: 2
source: 1
related: guides/mqtt-tasmota, guides/home-assistant, recipes/lights
---

[Zigbee2MQTT](https://www.zigbee2mqtt.io/) novieto katru Zigbee ierīci jūsu mājas MQTT brokerī. Node-RED savienojas ar to pašu brokeri, tāpēc plūsma var pārvērst balss komandu par Zigbee2MQTT ziņojumu, bet ierīces atjauninājumus par stāvokli Alexa un Google lietotnēm.

```note
Zigbee2MQTT un jūsu ierīces sazinās tikai ar jūsu pašu brokeri. Node-RED mezgli ir vienīgā daļa, kas savienojas ar šo pakalpojumu.
```

## Kas jums vajadzīgs {#need}

- Zigbee2MQTT, kas darbojas un ir savienots ar brokeri jūsu mājas tīklā (brokera iestatīšana aprakstīta pamācībā [MQTT ierīces un Tasmota](/help/guides/mqtt-tasmota)).
- Šī pakalpojuma mezgli Node-RED: skatiet [Instalējiet Node-RED mezglus](/help/start/install-nodes).
- Ierīce šeit katrai Zigbee ierīcei, ko vēlaties vadīt, ar nosaukumu, ko teiksiet. Šajā pamācībā izmantota Gaisma/ spuldze ar barošanu un spilgtumu.

## Kā darbojas plūsma {#shape}

```diagram
voice | Jūs sakāt | "Alexa, set [[device]] to 40 percent"
workflow | Jūsu ierīces mezgls | Nosūta msg.command SetBrightness un msg.payload 40
gear | Funkcija | Izveido Zigbee2MQTT ziņojumu
broker | mqtt out | Publicē to tēmā `zigbee2mqtt/[[topic]]/set`
light-bulb | Zigbee2MQTT | Iestata gaismu, pēc tam ziņo tās jauno stāvokli
```

Plūsmas apakšējā rinda klausās gaismas pašas tēmā. Ikreiz, kad Zigbee2MQTT ziņo par gaismu, arī pēc tam, kad kāds izmantojis tās slēdzi, plūsma nosūta jauno stāvokli stāvokļa mezglam.

## Mezgli {#nodes}

- **alexa-smart-home-v3**: saņem jūsu ierīces komandas.
- **function** (Command to Zigbee2MQTT): pārvērš katru komandu par JSON ziņojumu tēmai `zigbee2mqtt/[[topic]]/set`.
- **mqtt out**: publicē to jūsu brokerī.
- **mqtt in**: klausās gaismas tēmā; izvade iestatīta uz parsētu JSON objektu.
- **function** (State from Zigbee2MQTT): pārvērš ziņojumu par `power` un `brightness`.
- **alexa-smart-home-v3-state**: nosūta šo stāvokli uz Alexa un Google.

## Plūsma {#flow}

```flow zigbee2mqtt
```

## Importējiet {#import}

1. Izvēlieties **Kopēt plūsmu**, pēc tam Node-RED atveriet galveno izvēlni un izvēlieties **Import**. Ielīmējiet un izvēlieties **Import**.
2. Veiciet dubultklikšķi uz katra mezgla **alexa-smart-home-v3** (un tā stāvokļa mezgla), izvēlieties savu kontu un ierīci, pēc tam izvēlieties **Done**.
3. Abos MQTT mezglos izvēlieties savu brokeri. Plūsma izmanto tēmu [[topic]], kas veidota no jūsu ierīces nosaukuma. Zigbee2MQTT tā vietā izmanto ierīces draudzīgo nosaukumu (friendly name). Ja abi nosaukumi atšķiras, nomainiet nosaukumu pirmajā funkcijā un mezglā **mqtt in**.
4. Izvēlieties **Deploy**. Zem ierīces mezgla redzams **connected**.

## Izmēģiniet {#example}

Sakiet "Alexa, set [[device]] to 40 percent".

1. Ierīces mezgls nosūta `msg.command` `SetBrightness` ar `msg.payload` `40`.
2. Funkcija nosūta šo uz tēmu `zigbee2mqtt/[[topic]]/set`:

```json
{ "state": "ON", "brightness": 102 }
```

3. Zigbee2MQTT iestata gaismu un publicē tās stāvokli tēmā `zigbee2mqtt/[[topic]]`, piemēram, `{ "state": "ON", "brightness": 102, "linkquality": 120 }`.
4. Otrā funkcija nosūta stāvokļa mezglam `{ "power": "ON", "brightness": 40 }`, un Alexa un Google lietotnes parāda, ka gaisma ir ieslēgta ar 40%.

```check
Atveriet atkļūdošanas sānjoslu un pēc mezgla **mqtt in** pievienojiet mezglu **debug**. Tur parādās katras gaismas izmaiņas. Ja nekas nepienāk, pārbaudiet draudzīgo nosaukumu un to, vai abi MQTT mezgli izmanto to pašu brokeri, ko Zigbee2MQTT.
```

## Citas Zigbee ierīces {#other}

Tāda pati plūsma der kontaktdakšām, sensoriem un žalūzijām, ja nomaināt abas funkcijas. Zigbee2MQTT katras ierīces īpašības uzskaita tās lapā Zigbee2MQTT saskarnē, sadaļā **Exposes**. Nosaukumus, ko pieņem stāvokļa mezgls, skatiet [stāvokļa ziņojumos](/help/reference/state-messages).
