---
title: L'application affiche un état erroné
summary: Quand l'application Alexa ou Google affiche une lumière éteinte alors qu'elle est allumée, ou une ancienne température.
order: 3
source: 2
related: state/report-state, reference/state-messages
---

Les applications affichent le dernier état signalé par votre flux. S'il est faux, c'est que le flux ne signale pas un changement.

1. **Signaler l'état est-il activé** pour l'appareil ? Consultez [Signaler l'état](/help/state/report-state).
2. **Le nœud d'état reçoit-il le changement ?** Ajoutez un nœud debug avant le nœud d'état. Les changements faits sur l'appareil lui-même (son bouton, une minuterie) nécessitent une mise à jour hors bande depuis votre flux.
3. **Le message a-t-il le bon format ?** Il doit s'agir de `msg.payload.state` avec les bons noms et les bonnes valeurs. Consultez les [messages d'état](/help/reference/state-messages). Cherchez des avertissements dans la barre latérale de debug de Node-RED : le nœud d'état indique quoi corriger, par exemple `brightness must be a whole number from 0 to 100; got 500`.
4. **`msg.acknowledge` vaut-il true ?** Quand Auto Acknowledge est désactivé, les commandes arrivent avec `false` et leur état n'est pas signalé.
5. **Changements relatifs :** pour « plus lumineux » ou « augmente la température », le nœud d'état ajoute la variation au dernier état qu'il a signalé. Après le démarrage de Node-RED, ou quand un déploiement redémarre les nœuds, il ne connaît pas encore cet état. Envoyez une fois l'état réel de l'appareil depuis votre flux, puis après chaque changement fait sur l'appareil lui-même.
6. **Deux fois la même valeur :** une répétition du dernier état envoyé par votre flux est ignorée, et les mises à jour à moins d'une demi-seconde d'intervalle sont regroupées. Signalez le résultat (`volume: 40`) plutôt qu'une variation (`volumeDelta: 5`) quand vous le pouvez, pour que l'application affiche la valeur réelle.
