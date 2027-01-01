---
title: "Lys: tænd, sluk og lysstyrke"
summary: Tænd og sluk et lys, indstil lysstyrken, og vis dets status i Alexa- og Google-appen.
order: 1
source: 4
related: recipes/colour-lights, state/report-state, devices/types
device: BrightnessController
---

**Enhedstype:** Lys/pære. **Grænseflader:** Tænd/sluk, Lysstyrke. Virker med Alexa og Google. Slå **Rapportér status** til for enheden.

## Det kan du sige {#say}

```say
"Alexa, turn on [[device]]"
"Hey Google, sæt [[device]] til 40 procent"
"Alexa, dim [[device]]"
```

## Flowet {#flow}

Funktionen gør hver kommando til en besked til et lys, der kører Tasmota-firmware, og sender den via MQTT. Til en anden slags lys retter du funktionen, eller du erstatter den og MQTT-noden med noderne til dit lys.

```flow lights
```

## Importér det {#import}

1. Vælg **Kopiér flow**, åbn derefter hovedmenuen i Node-RED, og vælg **Import**. Indsæt, og vælg **Import**.
2. Dobbeltklik på hver **alexa-smart-home-v3**-node (og dens status-node), vælg din konto og din enhed, og vælg derefter **Done**.
3. Dobbeltklik på **Send to the light**, og vælg din MQTT-broker. Funktionen sender til Tasmota-topic [[topic]], som er dannet ud fra din enheds navn. Hvis dit lys bruger et andet topic, så ret det i funktionen.
4. Vælg **Deploy**. Under enhedens node ser du **connected**.

## Det, der kommer frem i dit flow {#messages}

| Du siger | msg.command | msg.payload |
|---|---|---|
| "turn on" | `TurnOn` | `"ON"` |
| "turn off" | `TurnOff` | `"OFF"` |
| "set to 40 percent" | `SetBrightness` | `40` |
| "brighter", "dim" (kun Alexa) | `AdjustBrightness` | `25` eller `-25` |

Hver besked har også `msg.name` (enhedens navn) og `msg.acknowledge`. Se [beskeder for hver grænseflade](/help/reference/messages).

## Vis lysets status {#state}

Flowet sender også hver kommando til status-noden, så Alexa- og Google-appen viser lyset som tændt eller slukket og med den lysstyrke, du har valgt. Ved "brighter" og "dim" lægger status-noden ændringen til den lysstyrke, den sidst meldte. Med version 0.6.0 af Node-RED-noderne beholder den lysstyrken, når du laver en deploy, og efter at Node-RED er startet, bruger den den seneste lysstyrke, tjenesten har, når den har hentet enhedslisten. Meld lysets faktiske lysstyrke fra dit flow, når du kan (se [rapportér status](/help/state/report-state)).
