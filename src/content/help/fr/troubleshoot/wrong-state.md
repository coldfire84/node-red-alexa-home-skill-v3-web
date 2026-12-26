---
title: L'application affiche un état erroné
summary: Quand l'application Alexa ou Google affiche une lumière éteinte alors qu'elle est allumée, ou une ancienne température.
order: 3
source: 1
related: state/report-state, reference/state-messages
---

Les applications affichent le dernier état signalé par votre flux. S'il est faux, c'est que le flux ne signale pas un changement.

1. **Signaler l'état est-il activé** pour l'appareil ? Consultez [Signaler l'état](/help/state/report-state).
2. **Le nœud d'état reçoit-il le changement ?** Ajoutez un nœud debug avant le nœud d'état. Les changements faits sur l'appareil lui-même (son bouton, une minuterie) nécessitent une mise à jour hors bande depuis votre flux.
3. **Le message a-t-il le bon format ?** Il doit s'agir de `msg.payload.state` avec les bons noms et les bonnes valeurs. Consultez les [messages d'état](/help/reference/state-messages). Cherchez des avertissements dans la barre latérale de debug de Node-RED.
4. **`msg.acknowledge` vaut-il true ?** Quand Auto Acknowledge est désactivé, les commandes arrivent avec `false` et leur état n'est pas signalé.
5. **Changements relatifs :** « plus lumineux » ou « augmente la température » ne sont pas convertis en état. Signalez plutôt la valeur obtenue.
6. **Deux fois la même valeur :** une mise à jour identique à la précédente est ignorée, si bien que de petits changements répétés peuvent se perdre. Signalez le résultat (`volume: 40`), pas une variation (`volumeDelta: 5`).
