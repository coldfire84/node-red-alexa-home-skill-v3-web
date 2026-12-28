---
title: Zigbee2MQTT
summary: Bruk Alexa og Google Home med Zigbee-enheter du kjører via Zigbee2MQTT, med MQTT-nodene i Node-RED.
order: 2
source: 1
related: guides/mqtt-tasmota, guides/home-assistant, recipes/lights
---

[Zigbee2MQTT](https://www.zigbee2mqtt.io/) legger hver Zigbee-enhet på MQTT-brokeren hjemme hos deg. Node-RED kobler seg til den samme brokeren, så en flyt kan gjøre en talekommando om til en Zigbee2MQTT-melding, og enhetens oppdateringer om til status for Alexa- og Google-appen.

```note
Zigbee2MQTT og enhetene dine snakker bare med din egen broker. Node-RED-nodene er den eneste delen som kobler seg til denne tjenesten.
```

## Dette trenger du {#need}

- Zigbee2MQTT som kjører og er koblet til en broker på hjemmenettverket ditt (se [MQTT-enheter og Tasmota](/help/guides/mqtt-tasmota) for hvordan du setter opp en broker).
- Nodene for denne tjenesten i Node-RED: se [Installer Node-RED-nodene](/help/start/install-nodes).
- En enhet her for hver Zigbee-enhet du vil styre, med navnet du vil si. Denne veiledningen bruker en enhet av typen Lys/pære med Strøm og Lysstyrke.

## Slik fungerer flyten {#shape}

```diagram
voice | Du sier | "Alexa, set [[device]] to 40 percent"
workflow | Noden for enheten din | Sender msg.command SetBrightness og msg.payload 40
gear | En funksjon | Lager en Zigbee2MQTT-melding
broker | mqtt out | Publiserer den på `zigbee2mqtt/[[topic]]/set`
light-bulb | Zigbee2MQTT | Stiller inn lyset og rapporterer deretter den nye statusen
```

Den nederste raden i flyten lytter på lysets eget topic. Hver gang Zigbee2MQTT rapporterer lyset, også etter at noen har brukt bryteren, sender flyten den nye statusen til statusnoden.

## Nodene {#nodes}

- **alexa-smart-home-v3**: mottar kommandoene for enheten din.
- **function** (Kommando til Zigbee2MQTT): gjør hver kommando om til en JSON-melding for topic `zigbee2mqtt/[[topic]]/set`.
- **mqtt out**: publiserer den på brokeren din.
- **mqtt in**: lytter på lysets topic, med utdata satt til et tolket JSON-objekt.
- **function** (Status fra Zigbee2MQTT): gjør rapporten om til `power` og `brightness`.
- **alexa-smart-home-v3-state**: sender den statusen til Alexa og Google.

## Flyten {#flow}

```flow zigbee2mqtt
```

## Importer den {#import}

1. Velg **Kopier flyt**, åpne deretter hovedmenyen i Node-RED og velg **Import**. Lim inn og velg **Import**.
2. Dobbeltklikk på hver **alexa-smart-home-v3**-node (og statusnoden), velg kontoen din og enheten din, og velg deretter **Done**.
3. Velg brokeren din i begge MQTT-nodene. Flyten bruker topic [[topic]], laget av navnet på enheten din. Zigbee2MQTT bruker i stedet enhetens friendly name. Hvis de to navnene er forskjellige, endrer du navnet i den første funksjonen og i **mqtt in**-noden.
4. Velg **Deploy**. Under noden for enheten ser du **connected**.

## Prøv den {#example}

Si "Alexa, set [[device]] to 40 percent".

1. Noden for enheten sender `msg.command` `SetBrightness` med `msg.payload` `40`.
2. Funksjonen sender dette til topic `zigbee2mqtt/[[topic]]/set`:

```json
{ "state": "ON", "brightness": 102 }
```

3. Zigbee2MQTT stiller inn lyset og publiserer statusen på `zigbee2mqtt/[[topic]]`, for eksempel `{ "state": "ON", "brightness": 102, "linkquality": 120 }`.
4. Den andre funksjonen sender `{ "power": "ON", "brightness": 40 }` til statusnoden, og Alexa- og Google-appen viser at lyset er på med 40 %.

```check
Åpne feilsøkingssidepanelet (debug), og legg til en **debug**-node etter **mqtt in**-noden. Hver endring av lyset vises der. Hvis ingenting kommer fram, kontrollerer du friendly name, og at begge MQTT-nodene bruker samme broker som Zigbee2MQTT.
```

## Andre Zigbee-enheter {#other}

Samme flyt fungerer for plugger, sensorer og persienner hvis du endrer de to funksjonene. Zigbee2MQTT viser egenskapene til hver enhet på enhetens side i Zigbee2MQTT-grensesnittet, under **Exposes**. Se [statusmeldinger](/help/reference/state-messages) for navnene statusnoden godtar.
