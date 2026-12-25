---
title: Votre premier flux
summary: Voyez une commande vocale arriver dans Node-RED. Aucun appareil connecté nécessaire.
order: 7
step: 5
source: 1
---

Ce flux affiche chaque commande dans la barre latérale de débogage de Node-RED, pour que vous puissiez tout tester avant de brancher de vrais appareils.

```flow first-flow
```

## L'importer {#import}

1. Choisissez **Copier le flux** ci-dessus.
2. Dans Node-RED, ouvrez le menu principal et choisissez **Import**.
3. Collez le flux et choisissez **Import**, puis cliquez dans votre espace de travail pour le placer.
4. Double-cliquez sur le nœud **alexa-smart-home-v3**, choisissez votre compte et votre appareil, puis choisissez **Done**.
5. Choisissez **Deploy**.

## L'essayer {#try}

1. Ouvrez la barre latérale de débogage dans Node-RED (l'icône d'insecte en haut à droite).
2. Dites « Alexa, allume [[device]] » ou « Hey Google, allume [[device]] ».
3. Un message apparaît dans la barre latérale, avec `msg.command` à `TurnOn` et `msg.payload` à `"ON"`.

```check
Votre commande vocale fonctionne. Ensuite, remplacez le nœud de débogage par quelque chose qui pilote un vrai appareil : les [recettes de flux](/help/recipes) vous montrent comment faire.
```

Si rien n'arrive, consultez [Alexa dit que l'appareil ne répond pas](/help/troubleshoot/not-responding).
