---
title: Venir d'un autre service
summary: Utilisez ce service en parallèle d'un autre, puis transférez vos appareils.
order: 4
source: 1
related: start/how-it-works
---

Les nœuds de ce service et ceux d'autres services similaires peuvent fonctionner côte à côte : vous pouvez donc tester avant de changer.

1. Créez un compte ici et suivez [Premiers pas](/help/start).
2. Ajoutez vos appareils ici. Tant que les deux services fonctionnent, donnez-leur des noms différents, pour qu'Alexa sache lequel vous voulez.
3. Vérifiez vos flux : ce service envoie `msg.command` et `msg.payload` (voir les [messages](/help/reference/messages)), les nœuds de réponse utilisent `msg.acknowledge`, et les nœuds d'état attendent `msg.payload.state`.
4. Remplacez les nœuds de l'autre service par ceux-ci, puis supprimez les appareils de l'autre service et de l'application Alexa.

Les services ne partagent aucune donnée : il vous faut un nouveau compte ici, et vos appareils doivent être définis à nouveau.
