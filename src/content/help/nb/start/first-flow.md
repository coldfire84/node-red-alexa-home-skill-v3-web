---
title: Den første flyten din
summary: Se en talekommando komme fram i Node-RED. Ingen smartenheter trengs.
order: 7
step: 5
source: 1
---

Denne flyten viser hver kommando i feilsøkingssidepanelet (debug) i Node-RED, så du kan teste alt før du kobler til ekte enheter.

```flow first-flow
```

## Importer den {#import}

1. Velg **Kopier flyt** ovenfor.
2. I Node-RED åpner du hovedmenyen og velger **Import**.
3. Lim inn flyten og velg **Import**, og klikk deretter på arbeidsområdet for å plassere den.
4. Dobbeltklikk på **alexa-smart-home-v3**-noden, velg kontoen din og enheten din, og velg deretter **Done**.
5. Velg **Deploy**.

## Prøv den {#try}

1. Åpne feilsøkingssidepanelet (debug) i Node-RED (insektikonet øverst til høyre).
2. Si "Alexa, turn on [[device]]" eller "Hey Google, slå på [[device]]".
3. En melding vises i sidepanelet med `msg.command` satt til `TurnOn` og `msg.payload` satt til `"ON"`.

```check
Du har en talekommando som fungerer. Bytt deretter ut debug-noden med noe som styrer en ekte enhet: [flytoppskriftene](/help/recipes) viser hvordan.
```

Hvis ingenting kommer fram, se [Alexa sier at enheten ikke svarer](/help/troubleshoot/not-responding).
