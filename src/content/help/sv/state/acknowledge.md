---
title: Bekräfta kommandon
summary: Tala om för Alexa och Google om ett kommando fungerade, i stället för att anta det.
order: 2
source: 1
related: state/report-state, reference/node-settings
---

Varje **alexa-smart-home-v3**-nod har **Auto Acknowledge** påslaget när du lägger till den. Noden talar då direkt om för Alexa eller Google att kommandot fungerade. Det är rätt för nästan alla flöden.

## Kontrollera först {#manual}

Om du vill kontrollera att enheten verkligen gjorde det den ombads göra (till exempel en garageport), stäng av **Auto Acknowledge** och svara själv:

1. Skicka meddelandet från **alexa-smart-home-v3**-noden genom dina egna noder. Behåll det ursprungliga meddelandet: dess dolda fält (`msg._messageId`, `msg._endpointId`, `msg._confId`) identifierar kommandot.
2. Sätt `msg.acknowledge` till `true` om det fungerade och `false` om inte.
3. Skicka det till en **alexa-smart-home-v3-resp**-nod.

```warning
Svaret måste nå tjänsten inom 2 sekunder efter kommandot. Kommer det senare säger Alexa eller Google att enheten inte svarar.
```

När Auto Acknowledge är avstängt kommer meddelandena med `msg.acknowledge` satt till `false`. Sätt det till `true` även innan de når en statusnod, annars rapporteras inte deras status.
