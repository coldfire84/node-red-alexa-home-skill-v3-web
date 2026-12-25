---
title: Il tuo primo flow
summary: Guarda un comando vocale arrivare in Node-RED. Non servono dispositivi smart.
order: 7
step: 5
source: 1
---

Questo flow mostra ogni comando nella barra laterale di debug di Node-RED, così puoi provare tutto prima di collegare dispositivi veri.

```flow first-flow
```

## Importalo {#import}

1. Scegli **Copia flow** qui sopra.
2. In Node-RED apri il menu principale e scegli **Import**.
3. Incolla il flow e scegli **Import**, poi fai clic nell'area di lavoro per posizionarlo.
4. Fai doppio clic sul nodo **alexa-smart-home-v3**, scegli il tuo account e il tuo dispositivo, poi scegli **Done**.
5. Scegli **Deploy**.

## Provalo {#try}

1. Apri la barra laterale di debug in Node-RED (l'icona a forma di insetto in alto a destra).
2. Di' "Alexa, accendi [[device]]" oppure "Hey Google, accendi [[device]]".
3. Nella barra laterale compare un messaggio con `msg.command` impostato su `TurnOn` e `msg.payload` impostato su `"ON"`.

```check
Il tuo comando vocale funziona. Ora sostituisci il nodo di debug con qualcosa che controlla un dispositivo vero: le [ricette di flow](/help/recipes) ti mostrano come.
```

Se non arriva nulla, consulta [Alexa dice che il dispositivo non risponde](/help/troubleshoot/not-responding).
