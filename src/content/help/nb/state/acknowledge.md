---
title: Bekrefte kommandoer
summary: Fortell Alexa og Google om en kommando fungerte, i stedet for å anta det.
order: 2
source: 2
related: state/report-state, reference/node-settings
---

Hver **alexa-smart-home-v3**-node har **Auto Acknowledge** slått på når du legger den til. Noden forteller da Alexa eller Google med en gang at kommandoen fungerte. Det er riktig for nesten alle flyter.

## Sjekk først {#manual}

Hvis du vil sjekke at enheten faktisk gjorde det den ble bedt om (for eksempel en garasjeport), slår du av **Auto Acknowledge** og svarer selv:

1. Send meldingen fra **alexa-smart-home-v3**-noden gjennom dine egne noder. Behold den opprinnelige meldingen: de skjulte feltene (`msg._messageId`, `msg._endpointId`, `msg._confId`) identifiserer kommandoen.
2. Sett `msg.acknowledge` til `true` hvis det fungerte, og `false` hvis ikke.
3. Send den til en **alexa-smart-home-v3-resp**-node.

```warning
Svar innen 1 sekund etter kommandoen. Alexa slutter å vente etter omtrent 1,5 sekunder og Google etter 2 sekunder, og sier da at enheten ikke svarer. En svarnode som får et svar for sent, viser en advarsel i Node-RED.
```

Når Auto Acknowledge er av, kommer meldingene med `msg.acknowledge` satt til `false`. Sett den til `true` også før de når en statusnode, ellers blir ikke statusen deres rapportert.
