---
title: Zigbee2MQTT
summary: Utilisez Alexa et Google Home avec les appareils Zigbee que vous gérez avec Zigbee2MQTT, grâce aux nœuds MQTT de Node-RED.
order: 2
source: 1
related: guides/mqtt-tasmota, guides/home-assistant, recipes/lights
---

[Zigbee2MQTT](https://www.zigbee2mqtt.io/) place chaque appareil Zigbee sur le broker MQTT de votre domicile. Node-RED se connecte au même broker : un flux peut donc transformer une commande vocale en message Zigbee2MQTT, et les mises à jour de l'appareil en état pour les applications Alexa et Google.

```note
Zigbee2MQTT et vos appareils ne communiquent qu'avec votre propre broker. Les nœuds Node-RED sont la seule partie qui se connecte à ce service.
```

## Ce qu'il vous faut {#need}

- Zigbee2MQTT en fonctionnement et connecté à un broker sur votre réseau domestique (voir [Appareils MQTT et Tasmota](/help/guides/mqtt-tasmota) pour installer un broker).
- Les nœuds de ce service dans Node-RED : voir [Installer les nœuds Node-RED](/help/start/install-nodes).
- Un appareil sur ce site pour chaque appareil Zigbee que vous voulez piloter, avec le nom que vous prononcerez. Ce guide utilise un appareil Lumière / Ampoule avec Alimentation et Luminosité.

## Comment fonctionne le flux {#shape}

```diagram
voice | Vous parlez | « Alexa, mets [[device]] à 40 pour cent »
workflow | Le nœud de votre appareil | Envoie msg.command SetBrightness et msg.payload 40
gear | Une fonction | Construit un message Zigbee2MQTT
broker | mqtt out | Le publie sur `zigbee2mqtt/[[topic]]/set`
light-bulb | Zigbee2MQTT | Règle la lumière, puis signale son nouvel état
```

La rangée du bas du flux écoute le topic propre à la lumière. Chaque fois que Zigbee2MQTT signale l'état de la lumière, y compris après que quelqu'un a utilisé son interrupteur, le flux envoie le nouvel état au nœud d'état.

## Les nœuds {#nodes}

- **alexa-smart-home-v3** : reçoit les commandes destinées à votre appareil.
- **function** (Command to Zigbee2MQTT) : transforme chaque commande en message JSON pour le topic `zigbee2mqtt/[[topic]]/set`.
- **mqtt out** : le publie sur votre broker.
- **mqtt in** : écoute le topic de la lumière, avec la sortie réglée sur un objet JSON analysé.
- **function** (State from Zigbee2MQTT) : transforme le rapport en `power` et `brightness`.
- **alexa-smart-home-v3-state** : envoie cet état à Alexa et Google.

## Le flux {#flow}

```flow zigbee2mqtt
```

## L'importer {#import}

1. Choisissez **Copier le flux**, puis dans Node-RED ouvrez le menu principal et choisissez **Import**. Collez le flux et choisissez **Import**.
2. Double-cliquez sur chaque nœud **alexa-smart-home-v3** (et sur son nœud d'état), choisissez votre compte et votre appareil, puis choisissez **Done**.
3. Choisissez votre broker dans les deux nœuds MQTT. Le flux utilise le topic [[topic]], formé à partir du nom de votre appareil. Zigbee2MQTT utilise plutôt le nom convivial (friendly name) de l'appareil : s'ils diffèrent, changez le nom dans la première fonction et dans le nœud **mqtt in**.
4. Choisissez **Deploy**. Sous le nœud de l'appareil, vous voyez **connected**.

## L'essayer {#example}

Dites « Alexa, mets [[device]] à 40 pour cent ».

1. Le nœud de l'appareil envoie `msg.command` `SetBrightness` avec `msg.payload` `40`.
2. La fonction envoie ceci sur le topic `zigbee2mqtt/[[topic]]/set` :

```json
{ "state": "ON", "brightness": 102 }
```

3. Zigbee2MQTT règle la lumière et publie son état sur `zigbee2mqtt/[[topic]]`, par exemple `{ "state": "ON", "brightness": 102, "linkquality": 120 }`.
4. La seconde fonction envoie `{ "power": "ON", "brightness": 40 }` au nœud d'état, et les applications Alexa et Google affichent la lumière allumée à 40 %.

```check
Ouvrez la barre latérale de débogage et ajoutez un nœud **debug** après le nœud **mqtt in** : chaque changement de la lumière s'y affiche. Si rien n'arrive, vérifiez le nom convivial et que les deux nœuds MQTT utilisent le même broker que Zigbee2MQTT.
```

## Autres appareils Zigbee {#other}

Le même schéma fonctionne pour les prises, les capteurs et les stores : il suffit de modifier les deux fonctions. Zigbee2MQTT liste les propriétés de chaque appareil sur sa page dans l'interface web de Zigbee2MQTT, sous **Exposes**. Consultez les [messages d'état](/help/reference/state-messages) pour les noms acceptés par le nœud d'état.
