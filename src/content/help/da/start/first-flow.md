---
title: Dit første flow
summary: Se en stemmekommando komme frem i Node-RED. Ingen smartenheder nødvendige.
order: 7
step: 5
source: 1
---

Dette flow viser hver kommando i Node-RED's debug-sidepanel, så du kan teste det hele, før du forbinder rigtige enheder.

```flow first-flow
```

## Importér det {#import}

1. Vælg **Kopiér flow** ovenfor.
2. I Node-RED skal du åbne hovedmenuen og vælge **Import**.
3. Indsæt flowet, og vælg **Import**, og klik derefter på dit arbejdsområde for at placere det.
4. Dobbeltklik på **alexa-smart-home-v3**-noden, vælg din konto og din enhed, og vælg derefter **Done**.
5. Vælg **Deploy**.

## Prøv det {#try}

1. Åbn debug-sidepanelet i Node-RED (bug-ikonet øverst til højre).
2. Sig "Alexa, turn on [[device]]" eller "Hey Google, tænd for [[device]]".
3. Der vises en besked i sidepanelet med `msg.command` sat til `TurnOn` og `msg.payload` sat til `"ON"`.

```check
Du har en stemmekommando, der virker. Udskift derefter debug-noden med noget, der styrer en rigtig enhed: [flow-opskrifterne](/help/recipes) viser hvordan.
```

Hvis der ikke kommer noget frem, så se [Alexa siger, at enheden ikke svarer](/help/troubleshoot/not-responding).
