---
title: "Alexa dit « l'appareil ne répond pas »"
summary: Les vérifications dans l'ordre, pour un appareil ou pour tous.
order: 1
source: 4
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

Commencez par cerner le problème.

- **Tous les appareils sont arrêtés ?** Commencez par les vérifications 1 à 3, pour le compte et la connexion de Node-RED.
- **Un seul appareil ?** Commencez par les vérifications 4 à 7, pour le flux de cet appareil.
- **Cela n'a jamais fonctionné ?** Reprenez [Premiers pas](/help/start) depuis le début.

## 1. Vérifier que le nœud est connecté {#connected}

Dans Node-RED, regardez sous n'importe quel nœud **alexa-smart-home-v3**. Il doit indiquer **connected** avec un point vert. Sinon, consultez [Le nœud affiche « disconnected »](/help/troubleshoot/node-disconnected).

## 2. Vérifier que la commande arrive dans Node-RED {#debug}

Ajoutez un nœud **debug** après le nœud **alexa-smart-home-v3** de l'appareil, réglez-le pour afficher le message complet, puis faites un Deploy. Répétez la commande vocale et surveillez la barre latérale de debug.

- Si un message arrive, le service et le nœud fonctionnent. Passez à la vérification 4.
- Si aucun message n'arrive, passez à la vérification 3.

## 3. Vérifier que le compte est associé {#linked}

Ouvrez l'application Alexa ou Google Home et vérifiez que la skill ou le service est toujours associé. Si vous avez changé votre mot de passe ou retiré les liaisons, associez à nouveau : [Connecter Alexa](/help/start/connect-alexa) ou [Connecter Google Home](/help/start/connect-google).

## 4. Vérifier que le nœud confirme la commande {#acknowledge}

Quand **Auto Acknowledge** est désactivé, votre flux doit répondre dans la seconde. Alexa cesse d'attendre après environ 1,5 seconde et Google après 2 secondes, puis ils disent que l'appareil ne répond pas. Réactivez-le, ou consultez [Confirmer les commandes](/help/state/acknowledge).

## 5. Vérifier le réglage Signaler l'état {#report-state}

Si **Signaler l'état** est activé mais que votre flux n'envoie jamais d'état, Alexa peut afficher l'appareil comme ne répondant pas. Envoyez l'état, ou désactivez Signaler l'état. Consultez [Signaler l'état](/help/state/report-state).

## 6. Vérifier le nom de l'appareil {#renamed}

Alexa utilise le nouveau nom quelques secondes après l'enregistrement. Vérifiez que le nom que vous prononcez correspond au nom dans **Mes appareils**, et mettez à jour les routines qui utilisaient l'ancien.

## 7. Vérifier votre propre broker MQTT {#local-broker}

Si vos appareils utilisent MQTT, le broker de votre réseau domestique (Mosquitto, par exemple) doit fonctionner. S'il est arrêté, la commande arrive dans Node-RED mais pas à l'appareil. Regardez sous vos nœuds **mqtt in** et **mqtt out** : ils indiquent **connected** tant que le broker fonctionne.

## Si le problème persiste {#still}

Lisez le journal de Node-RED. Les nœuds y écrivent ce qu'ils font, avec des avertissements qui disent ce qui n'a pas marché. Il se trouve dans le terminal où tourne Node-RED ; avec Docker, exécutez `docker logs -f` suivi du nom de votre conteneur Node-RED.

Vérifiez si vous avez atteint une [limite](/help/troubleshoot/limits), puis consultez [Demander de l'aide](/help/troubleshoot/asking-for-help).
