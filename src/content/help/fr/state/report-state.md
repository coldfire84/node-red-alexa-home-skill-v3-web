---
title: Afficher l'état dans les applications Alexa et Google
summary: Permettez aux applications d'afficher si une lumière est allumée, et aux capteurs de lancer des routines Alexa.
order: 1
source: 2
contexts: report-state
related: state/acknowledge, reference/state-messages, troubleshoot/wrong-state
---

Le rapport d'état permet aux applications Alexa et Google Home d'afficher l'état de vos appareils, par exemple si une lumière est allumée ou la température de la pièce, et permet aux capteurs de lancer des routines Alexa. Il est facultatif : les commandes vocales fonctionnent sans lui.

## Activer Signaler l'état {#turn-on}

1. Dans **Mes appareils**, choisissez **Modifier** pour l'appareil.
2. Sous **Rapport d'état**, activez **Signaler l'état** et choisissez **Enregistrer**.

```warning
Désactivez Signaler l'état pour tout appareil dont vous n'envoyez pas l'état. Sinon, Alexa demande un état qui ne change jamais et peut afficher l'appareil comme ne répondant pas.
```

## Envoyer l'état depuis votre flux {#send}

Ajoutez un nœud **alexa-smart-home-v3-state** pour l'appareil et envoyez-lui des messages. Il y a deux façons de faire, et la plupart des flux utilisent les deux :

1. **Après une commande :** reliez directement le nœud **alexa-smart-home-v3** au nœud d'état. Le nœud d'état convertit la commande en état pour vous, par exemple `TurnOn` en `power: "ON"`.
2. **Quand l'appareil change de lui-même** (son propre bouton, une minuterie, une autre application) : envoyez le nouvel état depuis votre propre nœud function. C'est une mise à jour hors bande. Elle n'a pas de `msg.command`, elle n'a donc pas besoin de `msg.acknowledge` :

```js
return { payload: { state: { power: msg.payload } } };
```

La [recette pour les prises](/help/recipes/plugs) montre les deux. Utilisez un nœud d'état par appareil, pour le même appareil que son nœud de commande.

## Ce que le nœud d'état fait des commandes {#limits}

- Les changements relatifs (« plus lumineux », « plus chaud », « augmente la température ») sont ajoutés au dernier état signalé par le nœud, en restant dans la plage permise. Pour « plus chaud » et « plus froid », il suppose une variation de 500 kelvins : si votre flux change la lumière d'une autre valeur, signalez la valeur réelle.
- Après le démarrage de Node-RED, ou quand un déploiement redémarre les nœuds, le nœud ne connaît pas encore la valeur actuelle. En attendant, il ne signale rien pour la luminosité et la température de couleur, et envoie la variation pour le pourcentage, la plage, le volume et la température de consigne. Envoyez une fois l'état de l'appareil pour la définir.
- Google envoie les vitesses de ventilateur de `"S1"` à `"S10"`. Le nœud d'état les signale comme `rangeValue` de 1 à 10. Dans un état construit par votre flux, utilisez le nombre.
- Les scènes, les changements de chaîne et la lecture n'ont pas d'état. Le nœud d'état les ignore.
- Le mode de thermostat `ON` de Google n'est pas un état que le nœud accepte : consultez [thermostats](/help/recipes/thermostats#on).
- Ne copiez pas `msg.command` dans vos propres messages d'état.

## Quand les applications se mettent à jour {#when}

Les lumières, prises, serrures, thermostats, ventilateurs, stores et (Alexa uniquement) les capteurs de contact et de mouvement sont mis à jour immédiatement dans Alexa et Google. Les autres types d'appareils affichent l'état enregistré quand l'application le demande, par exemple quand vous ouvrez l'appareil.

La première mise à jour d'un appareil est envoyée tout de suite. Les mises à jour de la demi-seconde suivante sont regroupées et envoyées ensemble : une valeur plus récente remplace une plus ancienne, et les variations (les noms qui se terminent par Delta) s'additionnent. Une répétition du dernier état envoyé par votre flux est ignorée, sauf pour les variations. Le service ignore aussi une mise à jour identique à l'état qu'il a déjà.

Toutes les interfaces n'ont pas d'état : consultez les [messages d'état](/help/reference/state-messages).
