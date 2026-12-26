---
title: Bekræft kommandoer
summary: Fortæl Alexa og Google, om en kommando virkede, i stedet for at gå ud fra det.
order: 2
source: 1
related: state/report-state, reference/node-settings
---

Hver **alexa-smart-home-v3**-node har **Auto Acknowledge** slået til, når du tilføjer den. Noden fortæller så Alexa eller Google med det samme, at kommandoen virkede. Det er det rigtige for næsten alle flows.

## Tjek først {#manual}

Hvis du vil tjekke, at enheden virkelig gjorde det, den blev bedt om (for eksempel en garageport), så slå **Auto Acknowledge** fra, og svar selv:

1. Send beskeden fra **alexa-smart-home-v3**-noden gennem dine egne noder. Behold den oprindelige besked: dens skjulte felter (`msg._messageId`, `msg._endpointId`, `msg._confId`) identificerer kommandoen.
2. Sæt `msg.acknowledge` til `true`, hvis det virkede, og til `false`, hvis ikke.
3. Send den til en **alexa-smart-home-v3-resp**-node.

```warning
Svaret skal nå frem til tjenesten inden for 2 sekunder efter kommandoen. Kommer det senere, siger Alexa eller Google, at enheden ikke svarer.
```

Når Auto Acknowledge er slået fra, kommer beskederne med `msg.acknowledge` sat til `false`. Sæt det også til `true`, før de når en status-node, ellers bliver deres status ikke meldt.
