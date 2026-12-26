---
title: "Le nœud affiche « disconnected »"
summary: Quand Node-RED ne parvient pas à se connecter au service.
order: 6
source: 1
related: start/install-nodes, troubleshoot/linking-fails
---

Les nœuds Node-RED se connectent au service avec votre nom d'utilisateur et votre mot de passe, par une connexion chiffrée.

1. **Compte vérifié ?** Les nœuds ne peuvent pas se connecter tant que votre adresse e-mail n'est pas vérifiée.
2. **Nom d'utilisateur et mot de passe :** double-cliquez sur le nœud, ouvrez votre compte avec le bouton crayon et saisissez-les à nouveau. Si vous avez changé votre mot de passe sur ce site, saisissez ici le nouveau.
3. **Noms d'hôte :** laissez **MQTT Hostname** et **Web API Hostname** tels quels.
4. **Réseau :** Node-RED doit pouvoir joindre Internet sur le port 8883 (MQTT sur TLS) et le port 443 (HTTPS). Si le port 8883 est bloqué, la version 0.4.68 des nœuds se rabat sur le port 1883, sans chiffrement ; pour garder une connexion chiffrée, autorisez le 8883 et bloquez le 1883.
5. **Vérifier votre mot de passe :** ouvrez [/api/v1/devices](/api/v1/devices) dans votre navigateur et connectez-vous avec votre nom d'utilisateur et votre mot de passe. Vous devriez voir une page de texte sur vos appareils. En cas d'erreur, [réinitialisez votre mot de passe](/lost-password).

Le journal de Node-RED montre ce que font les nœuds, y compris leur version : consultez [Demander de l'aide](/help/troubleshoot/asking-for-help).
