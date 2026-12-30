---
title: "Alexa dit « l'appareil ne répond pas »"
summary: Les vérifications dans l'ordre, pour un appareil ou pour tous.
order: 1
source: 2
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

Commencez par cerner le problème.

- **Tous les appareils sont arrêtés ?** Commencez par les vérifications 1 à 3, pour le compte et la connexion de Node-RED.
- **Un seul appareil ?** Commencez par les vérifications 4 à 6, pour le flux de cet appareil.
- **Cela n'a jamais fonctionné ?** Reprenez [Premiers pas](/help/start) depuis le début.

## 1. Le nœud est-il connecté ? {#connected}

Dans Node-RED, regardez sous n'importe quel nœud **alexa-smart-home-v3**. Il doit indiquer **connected** avec un point vert. Sinon, consultez [Le nœud affiche « disconnected »](/help/troubleshoot/node-disconnected).

## 2. La commande arrive-t-elle dans Node-RED ? {#debug}

Ajoutez un nœud **debug** après le nœud **alexa-smart-home-v3** de l'appareil, réglez-le pour afficher le message complet, puis faites un Deploy. Répétez la commande vocale et surveillez la barre latérale de debug.

- Si un message arrive, le service et le nœud fonctionnent. Passez à la vérification 4.
- Si aucun message n'arrive, passez à la vérification 3.

## 3. Le compte est-il associé ? {#linked}

Ouvrez l'application Alexa ou Google Home et vérifiez que la skill ou le service est toujours associé. Si vous avez changé votre mot de passe ou retiré les liaisons, associez à nouveau : [Connecter Alexa](/help/start/connect-alexa) ou [Connecter Google Home](/help/start/connect-google).

## 4. Le nœud confirme-t-il la commande ? {#acknowledge}

Quand **Auto Acknowledge** est désactivé, votre flux doit répondre dans les 2 secondes, sinon Alexa dit que l'appareil ne répond pas. Réactivez-le, ou consultez [Confirmer les commandes](/help/state/acknowledge).

## 5. Signaler l'état est-il activé sans qu'aucun état ne soit envoyé ? {#report-state}

Si **Signaler l'état** est activé mais que votre flux n'envoie jamais d'état, Alexa peut afficher l'appareil comme ne répondant pas. Envoyez l'état, ou désactivez Signaler l'état. Consultez [Signaler l'état](/help/state/report-state).

## 6. L'appareil a-t-il été renommé ou modifié ? {#renamed}

Alexa utilise le nouveau nom quelques secondes après l'enregistrement. Vérifiez que le nom que vous prononcez correspond au nom dans **Mes appareils**, et mettez à jour les routines qui utilisaient l'ancien.

## Toujours bloqué ? {#still}

Vérifiez si vous avez atteint une [limite](/help/troubleshoot/limits), puis consultez [Demander de l'aide](/help/troubleshoot/asking-for-help).
