---
title: Pāreja no cita pakalpojuma
summary: Izmantojiet šo pakalpojumu līdzās citam, pēc tam pārceliet savas ierīces.
order: 4
source: 1
related: start/how-it-works
---

Šī pakalpojuma mezgli un citu līdzīgu pakalpojumu mezgli var darboties līdzās, tāpēc pirms pārejas varat visu pārbaudīt.

1. Izveidojiet kontu šeit un sekojiet sadaļai [Darba sākšana](/help/start).
2. Pievienojiet savas ierīces šeit. Kamēr darbojas abi pakalpojumi, piešķiriet tām atšķirīgus nosaukumus, lai Alexa zinātu, kuru jūs domājat.
3. Pārbaudiet savas plūsmas: šis pakalpojums sūta `msg.command` un `msg.payload` (skatiet [ziņojumi](/help/reference/messages)), atbildes mezgli izmanto `msg.acknowledge`, bet stāvokļa mezgli gaida `msg.payload.state`.
4. Aizstājiet otra pakalpojuma mezglus ar šiem, pēc tam noņemiet ierīces no otra pakalpojuma un no Alexa lietotnes.

Pakalpojumi nekādus datus nekoplieto: šeit vajadzīgs jauns konts, un ierīces jādefinē no jauna.
