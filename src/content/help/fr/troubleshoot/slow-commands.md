---
title: Les commandes sont lentes ou échouent
summary: Ce que montre la section Activité de Mon compte, et ce qu'il faut changer.
order: 8
source: 2
contexts: troubleshoot
related: troubleshoot/not-responding, troubleshoot/node-disconnected, state/acknowledge
---

**Mon compte** comporte une section **Activité** avec vos 20 dernières commandes et l'endroit où passe le temps d'une commande moyenne. Les commandes devraient recevoir une réponse en moins d'une seconde. Alexa cesse d'attendre après environ 1,5 seconde et Google Home après 2 secondes. Une réponse lente et une réponse en échec ont donc souvent la même cause.

## Où passe le temps {#parts}

Une commande passe par trois parties :

- **Relais Alexa :** la skill Alexa transmet la commande à ce service. C'est une estimation, et Google Home n'a pas de relais.
- **Ce service :** il transmet la commande à Node-RED et renvoie la réponse.
- **Votre Node-RED et l'appareil :** du moment où la commande quitte ce service jusqu'à la réponse de votre flux. Votre connexion Internet, votre flux et l'appareil font tous partie de cette partie.

## Quand la plus grande partie du temps est dans Node-RED {#node-red}

C'est le cas habituel.

1. **Auto Acknowledge :** s'il est activé, le nœud répond dès que la commande arrive. S'il est désactivé, la réponse attend votre flux. Consultez [Confirmer les commandes](/help/state/acknowledge).
2. **Étapes lentes dans le flux :** un flux qui attend l'appareil, ou appelle un autre service, avant de répondre ajoute ce temps à chaque commande. Répondez d'abord, puis faites la partie lente.
3. **Connexion :** Node-RED sur une connexion chargée ou peu fiable, ou sur un ordinateur qui se met en veille, répond en retard. Un Raspberry Pi en Wi-Fi avec l'économie d'énergie activée en est un exemple courant.

## Résultats dans la liste {#results}

- **Pas de réponse à temps :** le nœud n'a pas répondu avant qu'Alexa ou Google Home cesse d'attendre. Vérifiez que le nœud indique connected et que votre flux répond.
- **Réponse trop tardive :** une réponse est arrivée après qu'Alexa a cessé d'attendre. Alexa avait déjà dit que l'appareil ne répond pas.
- **Node-RED hors ligne :** Node-RED n'était pas connecté quand la commande est arrivée, le service a donc répondu immédiatement. Consultez [Le nœud affiche « disconnected »](/help/troubleshoot/node-disconnected).
- **Aucun bridge n'a cet appareil :** Node-RED est en ligne, mais aucun de vos bridges n'a de nœud pour cet appareil, le service a donc répondu immédiatement. Ajoutez un nœud pour cet appareil dans Node-RED, ou supprimez l'appareil dans Mes appareils.
- **Node-RED ne répond pas :** plusieurs commandes de suite n'ont pas eu de réponse, le service répond donc immédiatement pendant quelques minutes. Il réessaie une fois par minute.
- **Appareil introuvable :** Alexa ou Google Home a demandé un appareil qui n'est plus dans Mes appareils. Le service leur indique qu'il a été supprimé. Si Alexa l'affiche encore, demandez à Alexa de rechercher des appareils.
- **Erreur Node-RED :** votre flux a répondu que la commande a échoué.

## Durée de conservation {#history}

Les totaux quotidiens sont conservés 30 jours. Les 20 dernières commandes sont gardées en mémoire uniquement et effacées au redémarrage du service. Consultez la [politique de confidentialité](/privacy#account-history).
