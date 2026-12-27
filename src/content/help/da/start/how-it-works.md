---
title: Sådan virker det
summary: Hvad der sker mellem "Alexa, turn on the lamp" og dit Node-RED-flow.
order: 1
source: 2
---

Dette websted forbinder Alexa og Google Home med dit eget Node-RED. Du beskriver dine enheder her, kobler din Alexa- eller Google-konto til, og Node-RED modtager hver kommando som en besked, som dit flow kan reagere på.

```sources
```

```diagram
voice | Du siger | "Alexa, turn on the lamp"
cloud | Alexa eller Google | Sender kommandoen til dette websted
server | Dette websted | Sender den videre til dit Node-RED over en sikker forbindelse
workflow | Dit flow | Modtager msg.command og msg.payload
light-bulb | Din enhed | Tænder, og derefter kan dit flow melde dens nye status
```

## Det skal du bruge {#what-you-need}

- Node-RED på en hjemmeserver, en lille enkeltkortcomputer eller en anden computer, der altid er tændt.
- Alexa-appen eller Google Home-appen på din telefon.
- Noget at styre: smartstik, lamper eller alt andet, som Node-RED kan tale med. Til at begynde med behøver du slet ingen hardware: dit første flow viser kun kommandoen i Node-RED.

## Trinene {#steps}

1. Opret og bekræft din konto.
2. Tilføj din første enhed på dette websted.
3. Installer Node-RED-noderne, og log ind med din konto.
4. Forbind Alexa, forbind Google Home, eller begge dele.
5. Byg dit første flow, og prøv en stemmekommando.

Hvert trin tager et par minutter. Du kan altid tilføje den anden assistent senere.
