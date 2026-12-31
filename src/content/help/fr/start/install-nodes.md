---
title: Installer les nœuds Node-RED
summary: Ajoutez les nœuds à Node-RED et connectez-vous avec votre compte.
order: 4
step: 3
source: 2
contexts: linking
---

## Installer {#install}

1. Dans Node-RED, ouvrez le menu principal (les trois traits en haut à droite) et choisissez **Manage palette**.
2. Ouvrez l'onglet **Install** et recherchez `node-red-contrib-alexa-smart-home`.
3. Choisissez **Install**. Les nœuds apparaissent dans la palette, dans le groupe **alexa**.

![La palette Node-RED : rechercher les nœuds et les installer](/static/help/install-nodes.webp)

## Se connecter {#sign-in}

1. Faites glisser un nœud **alexa-smart-home-v3** dans votre espace de travail et double-cliquez dessus.
2. À côté de **Account**, choisissez le bouton crayon pour ajouter un compte.
3. Saisissez votre nom d'utilisateur [[username]] et votre mot de passe pour ce site, puis choisissez **Add**.
4. Choisissez votre appareil dans la liste **Device**. Si vous venez de l'ajouter, utilisez le bouton d'actualisation à côté de la liste.
5. Choisissez **Done**, puis **Deploy**.

![Les paramètres du compte du nœud, avec les champs nom d'utilisateur et mot de passe](/static/help/account-config.webp)

```tip
Laissez **MQTT Hostname** et **Web API Hostname** tels quels. Vous ajoutez votre compte une seule fois et vous l'utilisez dans tous vos flux.
```

## Vérifier que tout fonctionne {#check}

Sous le nœud, vous voyez un point vert et **connected**. S'il indique **disconnected**, consultez [Le nœud indique « disconnected »](/help/troubleshoot/node-disconnected).

## Mettre à jour {#update}

1. Dans Node-RED, ouvrez le menu principal et choisissez **Manage palette**.
2. Dans l'onglet **Nodes**, trouvez `node-red-contrib-alexa-smart-home` et choisissez **update to** avec le nouveau numéro de version.
3. Redémarrez Node-RED lorsqu'il vous le demande. La nouvelle version fonctionne après le redémarrage.

Une fois Node-RED reconnecté, **Mes appareils** affiche la nouvelle version sous **Extension**.
