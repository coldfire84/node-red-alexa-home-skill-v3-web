---
title: "Lumières : allumer, éteindre et luminosité"
summary: Allumez et éteignez une lumière, réglez sa luminosité et affichez son état dans les applications Alexa et Google.
order: 1
source: 4
related: recipes/colour-lights, state/report-state, devices/types
device: BrightnessController
---

**Type d'appareil :** Lumière / Ampoule. **Interfaces :** Alimentation, Luminosité. Fonctionne avec Alexa et Google. Activez **Signaler l'état** pour l'appareil.

## Ce que vous pouvez dire {#say}

```say
« Alexa, allume [[device]] »
« Hey Google, mets [[device]] à 40 pour cent »
« Alexa, baisse [[device]] »
```

## Le flux {#flow}

La fonction transforme chaque commande en message pour une lumière sous firmware Tasmota, envoyé en MQTT. Pour un autre type de lumière, modifiez la fonction, ou remplacez-la, ainsi que le nœud MQTT, par les nœuds de votre lumière.

```flow lights
```

## L'importer {#import}

1. Choisissez **Copier le flux**, puis dans Node-RED ouvrez le menu principal et choisissez **Import**. Collez le flux et choisissez **Import**.
2. Double-cliquez sur chaque nœud **alexa-smart-home-v3** (et sur son nœud d'état), choisissez votre compte et votre appareil, puis choisissez **Done**.
3. Double-cliquez sur **Send to the light** et choisissez votre broker MQTT. La fonction envoie sur le topic Tasmota [[topic]], formé à partir du nom de votre appareil. Si votre lumière utilise un autre topic, changez-le dans la fonction.
4. Choisissez **Deploy**. Sous le nœud de l'appareil, vous voyez **connected**.

## Ce qui arrive dans votre flux {#messages}

| Vous dites | msg.command | msg.payload |
|---|---|---|
| « allume » | `TurnOn` | `"ON"` |
| « éteins » | `TurnOff` | `"OFF"` |
| « mets à 40 pour cent » | `SetBrightness` | `40` |
| « plus lumineux », « baisse » (Alexa uniquement) | `AdjustBrightness` | `25` ou `-25` |

Chaque message contient aussi `msg.name` (le nom de l'appareil) et `msg.acknowledge`. Consultez les [messages pour chaque interface](/help/reference/messages).

## Afficher l'état de la lumière {#state}

Le flux envoie aussi chaque commande au nœud d'état, pour que les applications Alexa et Google affichent la lumière allumée ou éteinte, avec la luminosité que vous avez réglée. Pour « plus lumineux » et « baisse », le nœud d'état ajoute la variation à la dernière luminosité qu'il a signalée. Avec la version 0.6.0 des nœuds Node-RED, il conserve cette luminosité lors d'un déploiement, et après le démarrage de Node-RED il utilise la dernière luminosité connue du service, une fois qu'il a la liste des appareils. Signalez depuis votre flux la luminosité réelle de la lumière quand vous le pouvez (voir [Signaler l'état](/help/state/report-state)).
