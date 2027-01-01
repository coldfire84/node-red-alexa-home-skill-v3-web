---
title: "Lampor: på, av och ljusstyrka"
summary: Tänd och släck en lampa, ställ in ljusstyrkan och visa dess status i Alexa- och Google-apparna.
order: 1
source: 4
related: recipes/colour-lights, state/report-state, devices/types
device: BrightnessController
---

**Enhetstyp:** Lampa/glödlampa. **Gränssnitt:** Ström, Ljusstyrka. Fungerar med Alexa och Google. Slå på **Rapportera status** för enheten.

## Det du kan säga {#say}

```say
"Alexa, turn on [[device]]"
"Hey Google, ställ in [[device]] på 40 procent"
"Alexa, dim [[device]]"
```

## Flödet {#flow}

Funktionen gör om varje kommando till ett meddelande för en lampa som kör Tasmota-firmware, och skickar det via MQTT. För en annan sorts lampa ändrar du funktionen, eller byter ut den och MQTT-noden mot noderna för din lampa.

```flow lights
```

## Importera det {#import}

1. Välj **Kopiera flöde**, öppna sedan huvudmenyn i Node-RED och välj **Import**. Klistra in och välj **Import**.
2. Dubbelklicka på varje **alexa-smart-home-v3**-nod (och dess statusnod), välj ditt konto och din enhet och välj sedan **Done**.
3. Dubbelklicka på **Send to the light** och välj din MQTT-broker. Funktionen skickar till Tasmota-topicet [[topic]], som bildas av enhetens namn. Om din lampa använder ett annat topic, ändra det i funktionen.
4. Välj **Deploy**. Under enhetens nod ser du **connected**.

## Det som kommer fram i ditt flöde {#messages}

| Du säger | msg.command | msg.payload |
|---|---|---|
| "turn on" | `TurnOn` | `"ON"` |
| "turn off" | `TurnOff` | `"OFF"` |
| "set to 40 percent" | `SetBrightness` | `40` |
| "brighter", "dim" (endast Alexa) | `AdjustBrightness` | `25` eller `-25` |

Varje meddelande har också `msg.name` (enhetens namn) och `msg.acknowledge`. Se [meddelanden för varje gränssnitt](/help/reference/messages).

## Visa lampans status {#state}

Flödet skickar varje kommando även till statusnoden, så att Alexa- och Google-apparna visar lampan som tänd eller släckt och med den ljusstyrka du ställde in. För "brighter" och "dim" lägger statusnoden till ändringen på den ljusstyrka den senast rapporterade. Med version 0.6.0 av Node-RED-noderna behåller den ljusstyrkan när du gör en deploy, och efter att Node-RED har startat använder den den senaste ljusstyrka som tjänsten har, när den väl har fått enhetslistan. Rapportera lampans verkliga ljusstyrka från ditt flöde när du kan (se [rapportera status](/help/state/report-state)).
