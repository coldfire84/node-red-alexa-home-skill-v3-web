---
title: Stores et ventilateurs
summary: Ouvrir, fermer et positionner des stores ; régler la vitesse des ventilateurs.
order: 5
source: 2
related: devices/types, reference/messages
---

**Type d'appareil :** Store intérieur ou Store extérieur, ou Ventilateur. **Interface :** Plage (et Alimentation pour un ventilateur). Fonctionne avec Alexa et Google.

Pour les stores, 0 correspond à fermé et 100 à ouvert. Pour les ventilateurs et les autres appareils, la plage va de 0 à 10 : faible vaut 1, moyen 5 et élevé 10.

## Ce que vous pouvez dire {#say}

```say
« Alexa, ouvre [[device|Lounge Blind]] »
« Alexa, mets [[device|Lounge Blind]] à 50 »
« Hey Google, ferme [[device|Lounge Blind]] »
```

## Le flux {#flow}

Ce flux est prévu pour un store sur un module de volet roulant Tasmota. Il garde la position en mémoire, pour que « monte » et « baisse » fonctionnent, et signale la nouvelle position comme état.

```flow blinds
```

## L'importer {#import}

1. Choisissez **Copier le flux**, puis dans Node-RED ouvrez le menu principal et choisissez **Import**. Collez le flux et choisissez **Import**.
2. Double-cliquez sur chaque nœud **alexa-smart-home-v3** (et sur son nœud d'état), choisissez votre compte et votre appareil, puis choisissez **Done**.
3. Choisissez votre broker MQTT dans **Send to the blind**. La fonction envoie sur le topic Tasmota [[topic]], formé à partir du nom de votre appareil. Si votre store utilise un autre topic, changez-le dans la fonction.
4. Choisissez **Deploy**. Sous le nœud de l'appareil, vous voyez **connected**.

## Ce qui arrive dans votre flux {#messages}

| Vous dites | msg.command | msg.payload |
|---|---|---|
| « ouvre », « ferme », « mets à 50 » | `SetRangeValue` | `100`, `0`, `50` |
| « monte », « baisse » (Alexa uniquement) | `AdjustRangeValue` | `10` ou `-10` |

## Ventilateurs {#fans}

Avec Google, la vitesse d'un ventilateur arrive sous forme de texte, de `"S1"` à `"S10"`. Reliée directement au nœud d'état, elle est signalée comme `rangeValue` de 1 à 10. Dans un état construit par votre flux, convertissez-la d'abord en nombre. Si le ventilateur a l'interface Alimentation, signalez un ventilateur éteint avec `power`, et non avec une vitesse de 0.
