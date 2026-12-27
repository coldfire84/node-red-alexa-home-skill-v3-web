---
title: Comment ça marche
summary: Ce qui se passe entre « Alexa, allume la lampe » et votre flux Node-RED.
order: 1
source: 2
---

Ce site relie Alexa et Google Home à votre propre Node-RED. Vous décrivez ici vos appareils, vous associez votre compte Alexa ou Google, et Node-RED reçoit chaque commande sous forme de message auquel votre flux peut réagir.

```sources
```

```diagram
voice | Vous parlez | « Alexa, allume la lampe »
cloud | Alexa ou Google | Envoie la commande à ce site
server | Ce site | La transmet à votre Node-RED par une connexion sécurisée
workflow | Votre flux | Reçoit msg.command et msg.payload
light-bulb | Votre appareil | S'allume, puis votre flux peut signaler son nouvel état
```

## Ce qu'il vous faut {#what-you-need}

- Node-RED, sur un serveur domestique, un petit ordinateur monocarte ou tout ordinateur qui reste allumé.
- L'application Alexa ou l'application Google Home sur votre téléphone.
- Quelque chose à piloter : des prises connectées, des lampes ou tout ce avec quoi Node-RED peut communiquer. Pour commencer, vous n'avez besoin d'aucun matériel : votre premier flux affiche simplement la commande dans Node-RED.

## Les étapes {#steps}

1. Créez votre compte et vérifiez-le.
2. Ajoutez votre premier appareil sur ce site.
3. Installez les nœuds Node-RED et connectez-vous avec votre compte.
4. Connectez Alexa, ou Google Home, ou les deux.
5. Créez votre premier flux et essayez une commande vocale.

Chaque étape prend quelques minutes. Vous pourrez ajouter l'autre assistant à tout moment.
