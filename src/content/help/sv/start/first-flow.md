---
title: Ditt första flöde
summary: Se ett röstkommando komma fram i Node-RED. Inga smarta enheter behövs.
order: 7
step: 5
source: 1
---

Det här flödet visar varje kommando i felsökningspanelen (debug) i Node-RED, så att du kan testa allt innan du ansluter riktiga enheter.

```flow first-flow
```

## Importera det {#import}

1. Välj **Kopiera flöde** ovan.
2. Öppna huvudmenyn i Node-RED och välj **Import**.
3. Klistra in flödet och välj **Import**, och klicka sedan på din arbetsyta för att placera det.
4. Dubbelklicka på **alexa-smart-home-v3**-noden, välj ditt konto och din enhet och välj sedan **Done**.
5. Välj **Deploy**.

## Prova det {#try}

1. Öppna felsökningspanelen (debug) i Node-RED (insektsikonen uppe till höger).
2. Säg "Alexa, turn on [[device]]" eller "Hey Google, slå på [[device]]".
3. Ett meddelande visas i panelen med `msg.command` satt till `TurnOn` och `msg.payload` satt till `"ON"`.

```check
Du har ett röstkommando som fungerar. Byt sedan ut debug-noden mot något som styr en riktig enhet: [flödesrecepten](/help/recipes) visar hur.
```

Om inget kommer fram, se [Alexa säger att enheten inte svarar](/help/troubleshoot/not-responding).
