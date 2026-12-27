---
title: Home Assistant
summary: Utilisez Alexa et Google Home avec les appareils que vous pilotez déjà dans Home Assistant, grâce à Node-RED et à ses nœuds Home Assistant.
order: 3
source: 1
related: guides/zigbee2mqtt, guides/mqtt-tasmota, state/report-state
---

Si vos appareils fonctionnent déjà dans [Home Assistant](https://www.home-assistant.io/), Node-RED peut leur transmettre les commandes vocales. Node-RED fait l'intermédiaire : le nœud de ce service reçoit une commande, et un nœud Home Assistant l'exécute. Home Assistant lui-même ne se connecte pas à ce service.

```note
Vous ajoutez toujours chaque appareil dans **Mes appareils** sur ce site, avec le nom que vous prononcerez. Le flux relie cet appareil à une entité de Home Assistant, par exemple `light.lounge_lamp`.
```

## Ce qu'il vous faut {#need}

- Node-RED avec les nœuds Home Assistant. Le plus simple est le module complémentaire Node-RED de Home Assistant, dont la connexion à Home Assistant est déjà configurée. Si Node-RED tourne ailleurs, installez `node-red-contrib-home-assistant-websocket` depuis la palette, puis indiquez l'adresse de votre Home Assistant et un jeton d'accès longue durée dans les paramètres de son serveur.
- Les nœuds de ce service dans ce même Node-RED : voir [Installer les nœuds Node-RED](/help/start/install-nodes).
- Un appareil sur ce site pour chaque entité que vous voulez piloter. Ce guide utilise un appareil Lumière / Ampoule avec Alimentation et Luminosité.

## Comment fonctionne le flux {#shape}

```diagram
voice | Vous parlez | « Hey Google, mets [[device|Lampe du salon]] à 40 pour cent »
workflow | Le nœud de votre appareil | Envoie msg.command SetBrightness et msg.payload 40
gear | Une fonction | Choisit l'action Home Assistant et ses données
house | Nœud Action | Appelle light.turn_on sur l'entité dans Home Assistant
light-bulb | Nœud Events: state | Voit l'entité changer et renvoie son état
```

Le flux comporte deux rangées. La rangée du haut transmet les commandes à Home Assistant. Celle du bas surveille l'entité, pour que les applications Alexa et Google affichent aussi les changements faits dans Home Assistant ou à l'interrupteur.

## Les nœuds {#nodes}

- **alexa-smart-home-v3** : reçoit les commandes destinées à votre appareil.
- **function** (Commande vers Home Assistant) : transforme chaque commande en `msg.payload` avec `action` et `data`.
- **Action** (nœuds Home Assistant) : réglez **Entity** sur votre lumière, par exemple `light.lounge_lamp`, et laissez **Action** vide : c'est la fonction qui le fournit.
- **Events: state** (nœuds Home Assistant) : réglez **Entity** sur la même lumière.
- **function** (État depuis Home Assistant) : transforme l'état de l'entité en `power` et `brightness`.
- **alexa-smart-home-v3-state** : envoie cet état à Alexa et Google.

La première fonction :

```js
// Turns commands into Home Assistant actions for a light
switch (msg.command) {
  case 'TurnOn':
    return { payload: { action: 'light.turn_on' } };
  case 'TurnOff':
    return { payload: { action: 'light.turn_off' } };
  case 'SetBrightness':
    return { payload: { action: 'light.turn_on', data: { brightness_pct: msg.payload } } };
  case 'AdjustBrightness':
    // Alexa only: "brighter" or "dim"
    return { payload: { action: 'light.turn_on', data: { brightness_step_pct: msg.payload } } };
}
return null;
```

La seconde fonction. Le nœud **Events: state** place l'état, `on` ou `off`, dans `msg.payload`, et l'entité complète dans `msg.data.new_state` ; Home Assistant donne la luminosité de 0 à 255 :

```js
// The light changed in Home Assistant: tell Alexa and Google
const state = { power: msg.payload === 'on' ? 'ON' : 'OFF' };
const level = msg.data && msg.data.new_state && msg.data.new_state.attributes.brightness;
if (typeof level === 'number') state.brightness = Math.round(level / 2.55);
return { payload: { state }, acknowledge: true };
```

## Le construire {#build}

1. Placez un nœud **alexa-smart-home-v3**, un nœud **function** et un nœud **Action** de la section Home Assistant de la palette, et reliez-les en rangée.
2. En dessous, placez un nœud **Events: state**, un nœud **function** et un nœud **alexa-smart-home-v3-state**, et reliez-les en rangée.
3. Collez les deux fonctions ci-dessus dans les nœuds function.
4. Double-cliquez sur chaque nœud de ce service, choisissez votre compte et votre appareil, puis choisissez **Done**. Dans les deux nœuds Home Assistant, choisissez votre serveur et votre lumière.
5. Choisissez **Deploy**. Sous le nœud de l'appareil, vous voyez **connected**.

## L'essayer {#example}

Dites « Hey Google, mets [[device|Lampe du salon]] à 40 pour cent ».

1. Le nœud de l'appareil envoie `msg.command` `SetBrightness` avec `msg.payload` `40`.
2. La fonction transmet ceci au nœud **Action** :

```json
{ "action": "light.turn_on", "data": { "brightness_pct": 40 } }
```

3. Home Assistant allume la lumière à 40 %, et son état devient `on` avec une luminosité de 102.
4. Le nœud **Events: state** voit le changement, et la seconde fonction envoie `{ "power": "ON", "brightness": 40 }` au nœud d'état. Les applications Alexa et Google affichent la lumière allumée à 40 %.

```check
Éteignez la lumière dans Home Assistant : en quelques secondes, les applications Alexa et Google l'affichent comme éteinte. Sinon, vérifiez que les deux nœuds Home Assistant utilisent la même entité et que **Signaler l'état** est activé pour l'appareil sur ce site.
```

## Autres entités {#other}

Les interrupteurs et les prises utilisent `switch.turn_on` et `switch.turn_off` ; les volets et stores (covers) utilisent `cover.set_cover_position` avec `position` ; les entités climate utilisent `climate.set_temperature` avec `temperature`. Home Assistant liste chaque action et ses données dans **Outils de développement**, puis **Actions**. Consultez les [messages d'état](/help/reference/state-messages) pour les noms acceptés par le nœud d'état.
