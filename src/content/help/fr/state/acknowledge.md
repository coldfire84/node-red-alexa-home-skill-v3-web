---
title: Confirmer les commandes
summary: Indiquez à Alexa et Google si une commande a fonctionné, au lieu de le supposer.
order: 2
source: 2
related: state/report-state, reference/node-settings
---

Chaque nœud **alexa-smart-home-v3** a **Auto Acknowledge** activé quand vous l'ajoutez. Le nœud indique alors immédiatement à Alexa ou Google que la commande a fonctionné. C'est le bon choix pour presque tous les flux.

## Vérifier d'abord {#manual}

Si vous voulez vérifier que l'appareil a vraiment fait ce qui lui était demandé (une porte de garage, par exemple), désactivez **Auto Acknowledge** et répondez vous-même :

1. Faites passer le message du nœud **alexa-smart-home-v3** par vos propres nœuds. Conservez le message d'origine : ses champs cachés (`msg._messageId`, `msg._endpointId`, `msg._confId`) identifient la commande.
2. Réglez `msg.acknowledge` sur `true` si cela a fonctionné, sur `false` sinon.
3. Envoyez-le à un nœud **alexa-smart-home-v3-resp**.

```warning
Répondez dans la seconde qui suit la commande. Alexa cesse d'attendre après environ 1,5 seconde et Google après 2 secondes, puis ils disent que l'appareil ne répond pas. Un nœud de réponse qui reçoit une réponse tardive affiche un avertissement dans Node-RED.
```

Quand Auto Acknowledge est désactivé, les messages arrivent avec `msg.acknowledge` à `false`. Réglez-le sur `true` avant qu'ils n'atteignent aussi un nœud d'état, sinon leur état n'est pas signalé.
