---
title: "Capteurs : température, humidité, mouvement et contact"
summary: Envoyez les mesures des capteurs à Alexa, pour les demander ou pour lancer des routines Alexa.
order: 6
source: 3
related: state/report-state, reference/state-messages
---

**Types d'appareils :** Capteur de température/humidité, Détecteur de mouvement, Capteur de contact, chacun avec l'interface du même nom. Ajoutez l'interface **Humidité** à un capteur de température qui mesure aussi l'humidité. Activez **Signaler l'état** pour chacun. Google ne reçoit pas ces capteurs.

Les capteurs ne reçoivent pas de commandes : votre flux envoie leurs mesures à un nœud d'état.

## Ce que vous pouvez dire {#say}

```say
« Alexa, quelle est la température du salon ? »
« Alexa, est-ce que Porte arrière est ouverte ? »
```

Amazon n'indique aucune demande vocale pour l'humidité : Alexa reçoit la mesure, et l'application Alexa l'affiche avec l'appareil.

Un détecteur de mouvement ou un capteur de contact peut aussi lancer une routine Alexa : dans l'application Alexa, créez une routine et choisissez le capteur sous **Smart Home** quand vous définissez ce qui la déclenche.

## Le flux {#flow}

Trois rangées, une par capteur. Chacune écoute un topic Tasmota et envoie la mesure au nœud d'état de ce capteur. Choisissez un appareil différent dans chaque nœud d'état. La première rangée envoie aussi l'humidité quand le capteur la mesure.

```flow sensors
```

## Ce qu'il faut envoyer {#state}

| Capteur | État à envoyer |
|---|---|
| Température | `{ "temperature": 21.5 }` dans l'unité de l'appareil |
| Humidité | `{ "humidity": 48 }`, l'humidité relative de 0 à 100 (nécessite les nœuds Node-RED 0.6.0) |
| Mouvement | `{ "motion": "DETECTED" }` ou `"NOT_DETECTED"` |
| Contact | `{ "contact": "DETECTED" }` (ouvert) ou `"NOT_DETECTED"` (fermé) |

Amazon demande au moins 30 secondes entre le `DETECTED` et le `NOT_DETECTED` d'un détecteur de mouvement (voir [Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html)). Beaucoup de capteurs attendent ce temps d'eux-mêmes. Si le vôtre revient plus tôt, retardez `NOT_DETECTED` dans votre flux, par exemple avec un nœud trigger.

Pour la plupart des automatisations, Node-RED lui-même est plus rapide et plus fiable qu'une routine Alexa : utilisez Alexa quand vous voulez qu'elle parle ou qu'elle pilote des appareils que seule Alexa connaît.
