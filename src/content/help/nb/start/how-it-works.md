---
title: Slik fungerer det
summary: Hva som skjer mellom "Alexa, turn on the lamp" og flyten din i Node-RED.
order: 1
source: 2
---

Dette nettstedet kobler Alexa og Google Home til ditt eget Node-RED. Du beskriver enhetene dine her, kobler til Alexa- eller Google-kontoen din, og Node-RED mottar hver kommando som en melding som flyten din kan reagere på.

```sources
```

```diagram
voice | Du sier | "Alexa, turn on the lamp"
cloud | Alexa eller Google | Sender kommandoen til dette nettstedet
server | Dette nettstedet | Sender den videre til Node-RED over en sikker tilkobling
workflow | Flyten din | Mottar msg.command og msg.payload
light-bulb | Enheten din | Slås på, og så kan flyten din rapportere den nye statusen
```

## Dette trenger du {#what-you-need}

- Node-RED på en hjemmeserver, en liten enkortsdatamaskin eller en annen datamaskin som alltid står på.
- Alexa-appen eller Google Home-appen på telefonen.
- Noe å styre: smartplugger, lys eller hva som helst Node-RED kan snakke med. For å komme i gang trenger du ingen maskinvare i det hele tatt: den første flyten din viser bare kommandoen i Node-RED.

## Trinnene {#steps}

1. Opprett og bekreft kontoen din.
2. Legg til den første enheten din på dette nettstedet.
3. Installer Node-RED-nodene, og logg på med kontoen din.
4. Koble til Alexa, koble til Google Home, eller begge deler.
5. Lag den første flyten din, og prøv en talekommando.

Hvert trinn tar noen minutter. Du kan legge til den andre assistenten når som helst senere.
