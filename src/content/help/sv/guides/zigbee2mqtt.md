---
title: Zigbee2MQTT
summary: Använd Alexa och Google Home med Zigbee-enheter som du kör via Zigbee2MQTT, med Node-RED:s MQTT-noder.
order: 2
source: 2
related: guides/mqtt-tasmota, guides/home-assistant, recipes/lights
---

[Zigbee2MQTT](https://www.zigbee2mqtt.io/) lägger varje Zigbee-enhet på MQTT-brokern i ditt hem. Node-RED ansluter till samma broker, så ett flöde kan göra om ett röstkommando till ett Zigbee2MQTT-meddelande och enhetens uppdateringar till status för Alexa- och Google-apparna.

```note
Zigbee2MQTT och dina enheter pratar bara med din egen broker. Node-RED-noderna är den enda delen som ansluter till den här tjänsten.
```

## Det här behöver du {#need}

- Zigbee2MQTT igång och anslutet till en broker i ditt hemnätverk (se [MQTT-enheter och Tasmota](/help/guides/mqtt-tasmota) om hur du sätter upp en broker).
- Den här tjänstens noder i Node-RED: se [Installera Node-RED-noderna](/help/start/install-nodes).
- En enhet här för varje Zigbee-enhet du vill styra, med det namn du kommer att säga. Den här guiden använder en enhet av typen Lampa/glödlampa med Ström och Ljusstyrka.

## Så fungerar flödet {#shape}

```diagram
voice | Du säger | "Alexa, set [[device]] to 40 percent"
workflow | Din enhets nod | Skickar msg.command SetBrightness och msg.payload 40
gear | En function | Bygger ett Zigbee2MQTT-meddelande
broker | mqtt out | Publicerar det på `zigbee2mqtt/[[topic]]/set`
light-bulb | Zigbee2MQTT | Ställer in lampan och rapporterar sedan dess nya status
```

Flödets nedre rad lyssnar på lampans eget topic. Varje gång Zigbee2MQTT rapporterar lampan, även efter att någon har använt dess strömbrytare, skickar flödet den nya statusen till statusnoden.

## Noderna {#nodes}

- **alexa-smart-home-v3**: tar emot kommandona för din enhet.
- **function** (Command to Zigbee2MQTT): gör om varje kommando till ett JSON-meddelande för topicet `zigbee2mqtt/[[topic]]/set`.
- **mqtt out**: publicerar det till din broker.
- **mqtt in**: lyssnar på lampans topic, med utdata inställd på ett tolkat JSON-objekt.
- **function** (State from Zigbee2MQTT): gör om rapporten till `power` och `brightness`.
- **alexa-smart-home-v3-state**: skickar den statusen till Alexa och Google.

## Flödet {#flow}

```flow zigbee2mqtt
```

## Importera det {#import}

1. Välj **Kopiera flöde**, öppna sedan huvudmenyn i Node-RED och välj **Import**. Klistra in och välj **Import**.
2. Dubbelklicka på varje **alexa-smart-home-v3**-nod (och dess statusnod), välj ditt konto och din enhet och välj sedan **Done**.
3. Välj din broker i båda MQTT-noderna. Flödet använder topicet [[topic]], som bildas av enhetens namn. Zigbee2MQTT använder i stället enhetens friendly name. Om de två namnen skiljer sig åt, ändra namnet i den första funktionen och i **mqtt in**-noden.
4. Välj **Deploy**. Under enhetens nod ser du **connected**.

## Prova det {#example}

Säg "Alexa, set [[device]] to 40 percent".

1. Enhetens nod skickar `msg.command` `SetBrightness` med `msg.payload` `40`.
2. Funktionen skickar det här till topicet `zigbee2mqtt/[[topic]]/set`:

```json
{ "state": "ON", "brightness": 102 }
```

3. Zigbee2MQTT ställer in lampan och publicerar dess status på `zigbee2mqtt/[[topic]]`, till exempel `{ "state": "ON", "brightness": 102, "linkquality": 120 }`.
4. Den andra funktionen skickar `{ "power": "ON", "brightness": 40 }` till statusnoden, och Alexa- och Google-apparna visar att lampan är på med 40 %.

```check
Öppna felsökningspanelen (debug) och lägg till en **debug**-nod efter **mqtt in**-noden. Varje ändring av lampan visas där. Om inget kommer fram, kontrollera friendly name och att båda MQTT-noderna använder samma broker som Zigbee2MQTT.
```

## Andra Zigbee-enheter {#other}

Samma flöde fungerar för kontakter, sensorer och persienner om du ändrar de två funktionerna. Zigbee2MQTT listar varje enhets egenskaper på enhetens sida i Zigbee2MQTT:s webbgränssnitt, under **Exposes**. Se [statusmeddelanden](/help/reference/state-messages) för de namn som statusnoden accepterar.
