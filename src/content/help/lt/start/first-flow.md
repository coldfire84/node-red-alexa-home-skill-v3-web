---
title: Jūsų pirmasis srautas
summary: Pamatykite, kaip balso komanda pasiekia Node-RED, be jokių išmaniųjų įrenginių.
order: 7
step: 5
source: 1
---

Šis srautas kiekvieną komandą parodo Node-RED derinimo (debug) šoninėje juostoje, todėl viską galite išbandyti prieš prijungdami tikrus įrenginius.

```flow first-flow
```

## Importuokite {#import}

1. Aukščiau pasirinkite **Kopijuoti srautą**.
2. Node-RED atidarykite pagrindinį meniu ir pasirinkite **Import**.
3. Įklijuokite srautą ir pasirinkite **Import**, tada spustelėkite darbo srityje, kad jį padėtumėte.
4. Dukart spustelėkite mazgą **alexa-smart-home-v3**, pasirinkite savo paskyrą ir įrenginį, tada pasirinkite **Done**.
5. Pasirinkite **Deploy**.

## Išbandykite {#try}

1. Node-RED atidarykite derinimo šoninę juostą (vabalo piktograma viršuje dešinėje).
2. Pasakykite „Alexa, turn on [[device]]“ arba „Hey Google, turn on [[device]]“.
3. Šoninėje juostoje atsiras pranešimas, kuriame `msg.command` yra `TurnOn`, o `msg.payload` yra `"ON"`.

```check
Turite veikiančią balso komandą. Toliau pakeiskite derinimo mazgą kuo nors, kas valdo tikrą įrenginį: [srautų receptuose](/help/recipes) parodyta, kaip tai padaryti.
```

Jei niekas neatkeliauja, žr. [Alexa sako, kad įrenginys neatsako](/help/troubleshoot/not-responding).
