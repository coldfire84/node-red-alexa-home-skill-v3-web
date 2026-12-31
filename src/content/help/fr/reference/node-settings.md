---
title: Paramètres des nœuds
summary: Les paramètres des nœuds de compte, de commande, d'état et de réponse.
order: 3
source: 2
related: start/install-nodes, state/acknowledge
---

Le paquet `node-red-contrib-alexa-smart-home` ajoute quatre nœuds. Cette page décrit la version 0.5.0, qui nécessite Node-RED 4.1 ou plus récent et Node.js 22.9 ou plus récent. La fenêtre de modification de chaque nœud affiche la version en bas.

| Nœud | Ce qu'il fait | Paramètres |
|---|---|---|
| Compte (configuration) | Se connecte au service | Username, Password, MQTT Hostname et Web API Hostname (à laisser tels quels) |
| alexa-smart-home-v3 | Envoie dans votre flux chaque commande destinée à un appareil | Account, Device, Auto Acknowledge, Topic (copié dans `msg.topic`) |
| alexa-smart-home-v3-state | Signale l'état d'un appareil | Account, Device |
| alexa-smart-home-v3-resp | Répond à une commande quand Auto Acknowledge est désactivé | aucun |

- Ajoutez votre compte une seule fois et utilisez-le dans tous vos flux.
- Dans les paramètres du compte, **Check account** teste le nom d'utilisateur et le mot de passe avant le déploiement. Il indique combien d'appareils compte le compte, ou pourquoi la connexion a échoué.
- Utilisez un nœud de commande et un nœud d'état par appareil.
- La liste **Device** se charge quand vous choisissez le compte. Après avoir ajouté un appareil sur ce site, utilisez le bouton d'actualisation à côté de la liste pour le voir.
- Chaque nœud affiche **connected** ou **disconnected** en dessous.

La version 0.5.0 n'a pas de réglage Context Store, ni de réglage pour n'envoyer l'état que des appareils listés. Les nœuds gardent en mémoire le dernier état de chaque appareil, et n'envoient l'état que des appareils de votre compte. Les flux créés avec des versions plus anciennes continuent de fonctionner.
