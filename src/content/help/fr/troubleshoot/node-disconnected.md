---
title: "Le nœud affiche « disconnected »"
summary: Quand Node-RED ne parvient pas à se connecter au service.
order: 6
source: 3
related: start/install-nodes, troubleshoot/linking-fails
---

Les nœuds Node-RED se connectent au service avec votre nom d'utilisateur et votre mot de passe, par une connexion chiffrée.

1. **Compte vérifié ?** Les nœuds ne peuvent pas se connecter tant que votre adresse e-mail n'est pas vérifiée.
2. **Nom d'utilisateur et mot de passe :** double-cliquez sur le nœud, ouvrez votre compte avec le bouton crayon et choisissez **Check account**. Il vous indique si le nom d'utilisateur et le mot de passe fonctionnent, et combien d'appareils compte le compte. Si vous avez changé votre mot de passe sur ce site, saisissez ici le nouveau.
3. **Noms d'hôte :** laissez **MQTT Hostname** et **Web API Hostname** tels quels.
4. **Réseau :** Node-RED doit pouvoir joindre Internet sur le port 8883 (MQTT sur TLS) et le port 443 (HTTPS). La version 0.5.0 des nœuds utilise uniquement le port 8883 et vérifie le certificat du serveur. Si le port 8883 est bloqué, les nœuds ne peuvent pas se connecter. Les versions plus anciennes se rabattaient sur le port 1883 sans chiffrement, ce que la 0.5.0 ne fait jamais.
5. **Versions :** la version 0.5.0 des nœuds nécessite Node-RED 4.1 ou plus récent et Node.js 22.9 ou plus récent. Avec des versions plus anciennes, restez sur la version 0.4.
6. **Vérifier votre mot de passe :** ouvrez [/api/v1/devices](/api/v1/devices) dans votre navigateur et connectez-vous avec votre nom d'utilisateur et votre mot de passe. Vous devriez voir une page de texte sur vos appareils. En cas d'erreur, [réinitialisez votre mot de passe](/lost-password).

Si le service refuse la connexion, le nœud en affiche la raison en dessous, par exemple « refused: not authorized ». Le journal de Node-RED montre ce que font les nœuds, y compris leur version quand ils se connectent. Consultez [Demander de l'aide](/help/troubleshoot/asking-for-help).
