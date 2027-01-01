---
title: "Lys: på, av og lysstyrke"
summary: Slå et lys på og av, still inn lysstyrken, og vis statusen i Alexa- og Google-appen.
order: 1
source: 4
related: recipes/colour-lights, state/report-state, devices/types
device: BrightnessController
---

**Enhetstype:** Lys/pære. **Grensesnitt:** Strøm, Lysstyrke. Fungerer med Alexa og Google. Slå på **Rapporter status** for enheten.

## Dette kan du si {#say}

```say
"Alexa, turn on [[device]]"
"Hey Google, sett [[device]] til 40 prosent"
"Alexa, dim [[device]]"
```

## Flyten {#flow}

Funksjonen gjør hver kommando om til en melding for et lys som kjører Tasmota-fastvare, og sender den over MQTT. For en annen type lys endrer du funksjonen, eller bytter ut den og MQTT-noden med nodene for lyset ditt.

```flow lights
```

## Importer den {#import}

1. Velg **Kopier flyt**, åpne deretter hovedmenyen i Node-RED og velg **Import**. Lim inn og velg **Import**.
2. Dobbeltklikk på hver **alexa-smart-home-v3**-node (og statusnoden), velg kontoen din og enheten din, og velg deretter **Done**.
3. Dobbeltklikk på **Send to the light** og velg MQTT-brokeren din. Funksjonen sender til Tasmota-topic [[topic]], laget av navnet på enheten din. Hvis lyset bruker et annet topic, endrer du det i funksjonen.
4. Velg **Deploy**. Under noden for enheten ser du **connected**.

## Dette kommer fram i flyten din {#messages}

| Du sier | msg.command | msg.payload |
|---|---|---|
| "turn on" | `TurnOn` | `"ON"` |
| "turn off" | `TurnOff` | `"OFF"` |
| "set to 40 percent" | `SetBrightness` | `40` |
| "brighter", "dim" (bare Alexa) | `AdjustBrightness` | `25` eller `-25` |

Hver melding har også `msg.name` (navnet på enheten) og `msg.acknowledge`. Se [meldinger for hvert grensesnitt](/help/reference/messages).

## Vis statusen til lyset {#state}

Flyten sender også hver kommando til statusnoden, så Alexa- og Google-appen viser lyset som på eller av og med lysstyrken du valgte. For "brighter" og "dim" legger statusnoden endringen til lysstyrken den sist rapporterte. Med versjon 0.6.0 av Node-RED-nodene beholder den den lysstyrken når du gjør en deploy, og etter at Node-RED har startet, bruker den den siste lysstyrken tjenesten har, når den har fått enhetslisten. Rapporter den faktiske lysstyrken til lyset fra flyten din når du kan (se [rapportere status](/help/state/report-state)).
