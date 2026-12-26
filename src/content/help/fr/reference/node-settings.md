---
title: Paramètres des nœuds
summary: Les paramètres des nœuds de compte, de commande, d'état et de réponse.
order: 3
source: 1
related: start/install-nodes, state/acknowledge
---

Le paquet `node-red-contrib-alexa-smart-home` ajoute quatre nœuds. Cette page décrit la version 0.4.68.

| Nœud | Ce qu'il fait | Paramètres |
|---|---|---|
| Compte (configuration) | Se connecte au service | Username, Password, MQTT Hostname et Web API Hostname (à laisser tels quels), Context Store (un stockage en mémoire) |
| alexa-smart-home-v3 | Envoie dans votre flux chaque commande destinée à un appareil | Account, Device, Auto Acknowledge |
| alexa-smart-home-v3-state | Signale l'état d'un appareil | Account, Device |
| alexa-smart-home-v3-resp | Répond à une commande quand Auto Acknowledge est désactivé | aucun |

- Ajoutez votre compte une seule fois et utilisez-le dans tous vos flux.
- Utilisez un nœud de commande et un nœud d'état par appareil.
- Après avoir ajouté un appareil sur ce site, utilisez le bouton d'actualisation à côté de la liste **Device** pour le voir.
- Chaque nœud affiche **connected** ou **disconnected** en dessous.
