---
title: Zigbee2MQTT
summary: Brug Alexa og Google Home med Zigbee-enheder, du kører via Zigbee2MQTT, med Node-RED's MQTT-noder.
order: 2
source: 1
related: guides/mqtt-tasmota, guides/home-assistant, recipes/lights
---

[Zigbee2MQTT](https://www.zigbee2mqtt.io/) sætter hver Zigbee-enhed på MQTT-brokeren i dit hjem. Node-RED forbinder sig til den samme broker, så et flow kan gøre en stemmekommando til en Zigbee2MQTT-besked og enhedens opdateringer til status for Alexa- og Google-appen.

```note
Zigbee2MQTT og dine enheder taler kun med din egen broker. Node-RED-noderne er den eneste del, der forbinder sig til denne tjeneste.
```

## Det skal du bruge {#need}

- Zigbee2MQTT, der kører og er forbundet til en broker på dit hjemmenetværk (se [MQTT-enheder og Tasmota](/help/guides/mqtt-tasmota) for at sætte en broker op).
- Noderne til denne tjeneste i Node-RED: se [Installer Node-RED-noderne](/help/start/install-nodes).
- En enhed her for hver Zigbee-enhed, du vil styre, med det navn, du vil sige. Denne vejledning bruger en enhed af typen Lys/pære med Tænd/sluk og Lysstyrke.

## Sådan virker flowet {#shape}

```diagram
voice | Du siger | "Alexa, set [[device]] to 40 percent"
workflow | Din enheds node | Sender msg.command SetBrightness og msg.payload 40
gear | En funktion | Bygger en Zigbee2MQTT-besked
broker | mqtt out | Udgiver den på `zigbee2mqtt/[[topic]]/set`
light-bulb | Zigbee2MQTT | Indstiller lyset og melder derefter dets nye status
```

Flowets nederste række lytter på lysets eget topic. Hver gang Zigbee2MQTT melder om lyset, også efter at nogen har brugt dets kontakt, sender flowet den nye status til status-noden.

## Noderne {#nodes}

- **alexa-smart-home-v3**: modtager kommandoerne til din enhed.
- **function** (Kommando til Zigbee2MQTT): gør hver kommando til en JSON-besked til topic `zigbee2mqtt/[[topic]]/set`.
- **mqtt out**: udgiver den på din broker.
- **mqtt in**: lytter på lysets topic, med output sat til et parset JSON-objekt.
- **function** (Status fra Zigbee2MQTT): gør meldingen til `power` og `brightness`.
- **alexa-smart-home-v3-state**: sender den status til Alexa og Google.

## Flowet {#flow}

```flow zigbee2mqtt
```

## Importér det {#import}

1. Vælg **Kopiér flow**, åbn derefter hovedmenuen i Node-RED, og vælg **Import**. Indsæt, og vælg **Import**.
2. Dobbeltklik på hver **alexa-smart-home-v3**-node (og dens status-node), vælg din konto og din enhed, og vælg derefter **Done**.
3. Vælg din broker i begge MQTT-noder. Flowet bruger topic [[topic]], som er dannet ud fra din enheds navn. Zigbee2MQTT bruger i stedet enhedens friendly name. Hvis de to navne er forskellige, så ret navnet i den første funktion og i **mqtt in**-noden.
4. Vælg **Deploy**. Under enhedens node ser du **connected**.

## Prøv det {#example}

Sig "Alexa, set [[device]] to 40 percent".

1. Enhedens node sender `msg.command` `SetBrightness` med `msg.payload` `40`.
2. Funktionen sender dette til topic `zigbee2mqtt/[[topic]]/set`:

```json
{ "state": "ON", "brightness": 102 }
```

3. Zigbee2MQTT indstiller lyset og udgiver dets status på `zigbee2mqtt/[[topic]]`, for eksempel `{ "state": "ON", "brightness": 102, "linkquality": 120 }`.
4. Den anden funktion sender `{ "power": "ON", "brightness": 40 }` til status-noden, og Alexa- og Google-appen viser lyset som tændt på 40 %.

```check
Åbn debug-sidepanelet, og tilføj en **debug**-node efter **mqtt in**-noden. Hver ændring af lyset vises der. Hvis der ikke kommer noget, så tjek friendly name, og at begge MQTT-noder bruger den samme broker som Zigbee2MQTT.
```

## Andre Zigbee-enheder {#other}

Det samme flow virker til stik, sensorer og persienner, hvis du retter de to funktioner. Zigbee2MQTT viser hver enheds egenskaber på enhedens side i Zigbee2MQTT-frontenden under **Exposes**. Se [statusbeskeder](/help/reference/state-messages) for de navne, status-noden accepterer.
