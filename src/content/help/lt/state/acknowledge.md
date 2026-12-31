---
title: Komandų patvirtinimas
summary: Praneškite Alexa ir Google, ar komanda pavyko, užuot laikę, kad pavyko.
order: 2
source: 2
related: state/report-state, reference/node-settings
---

Kiekviename mazge **alexa-smart-home-v3**, kai jį pridedate, **Auto Acknowledge** yra įjungtas. Tada mazgas iškart praneša Alexa ar Google, kad komanda pavyko. Beveik kiekvienam srautui to ir reikia.

## Pirmiau patikrinti {#manual}

Jei norite patikrinti, ar įrenginys tikrai padarė tai, ko buvo paprašytas (pavyzdžiui, garažo vartai), išjunkite **Auto Acknowledge** ir atsakykite patys:

1. Pranešimą iš mazgo **alexa-smart-home-v3** praleiskite per savo mazgus. Išsaugokite pradinį pranešimą: jo paslėpti laukai (`msg._messageId`, `msg._endpointId`, `msg._confId`) identifikuoja komandą.
2. Nustatykite `msg.acknowledge` į `true`, jei pavyko, arba `false`, jei ne.
3. Nusiųskite jį mazgui **alexa-smart-home-v3-resp**.

```warning
Atsakykite per 1 sekundę nuo komandos. Alexa nustoja laukti maždaug po 1,5 sekundės, o Google po 2 sekundžių, ir tada sako, kad įrenginys neatsako. Atsakymo mazgas, gavęs pavėluotą atsakymą, Node-RED rodo įspėjimą.
```

Kai Auto Acknowledge išjungtas, pranešimai atkeliauja su `msg.acknowledge`, nustatytu į `false`. Nustatykite jį į `true` ir prieš jiems pasiekiant būsenos mazgą, kitaip jų būsena nepranešama.
