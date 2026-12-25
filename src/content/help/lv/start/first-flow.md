---
title: Jūsu pirmā plūsma
summary: Redziet, kā balss komanda nonāk Node-RED. Viedierīces nav vajadzīgas.
order: 7
step: 5
source: 1
---

Šī plūsma parāda katru komandu Node-RED atkļūdošanas (debug) sānjoslā, lai jūs varētu visu pārbaudīt, pirms pievienojat īstas ierīces.

```flow first-flow
```

## Importējiet {#import}

1. Augstāk izvēlieties **Kopēt plūsmu**.
2. Node-RED atveriet galveno izvēlni un izvēlieties **Import**.
3. Ielīmējiet plūsmu un izvēlieties **Import**, pēc tam noklikšķiniet darba laukumā, lai to novietotu.
4. Veiciet dubultklikšķi uz mezgla **alexa-smart-home-v3**, izvēlieties savu kontu un ierīci, pēc tam izvēlieties **Done**.
5. Izvēlieties **Deploy**.

## Izmēģiniet {#try}

1. Node-RED atveriet atkļūdošanas sānjoslu (kukaiņa ikona augšējā labajā stūrī).
2. Sakiet "Alexa, turn on [[device]]" vai "Hey Google, turn on [[device]]".
3. Sānjoslā parādās ziņojums, kurā `msg.command` ir `TurnOn` un `msg.payload` ir `"ON"`.

```check
Jums ir strādājoša balss komanda. Tālāk aizstājiet atkļūdošanas mezglu ar kaut ko, kas vada īstu ierīci: [plūsmu receptēs](/help/recipes) parādīts, kā to izdarīt.
```

Ja nekas nepienāk, skatiet [Alexa saka, ka ierīce neatbild](/help/troubleshoot/not-responding).
