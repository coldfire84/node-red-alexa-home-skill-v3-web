---
title: Messages d'état
summary: Les noms et valeurs d'état qu'accepte le nœud d'état, et les interfaces qui affichent un état.
order: 2
source: 4
related: state/report-state, troubleshoot/wrong-state
---

Envoyez l'état à un nœud **alexa-smart-home-v3-state** dans `msg.payload.state`, avec un ou plusieurs de ces noms :

| Nom | Valeur |
|---|---|
| `power` | `"ON"` ou `"OFF"` |
| `brightness` | un nombre entier, de 0 à 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | 0 à 360, 0 à 1, 0 à 1 (envoyez les trois) |
| `colorTemperature` | en kelvins, un nombre entier de 1000 à 10000 |
| `percentage`, `percentageDelta` | un nombre entier de 0 à 100, une variation de -100 à 100 |
| `rangeValue`, `rangeValueDelta` | un nombre |
| `temperature` | un nombre, dans l'unité de l'appareil |
| `humidity` | un nombre de 0 à 100, l'humidité relative (appareils avec l'interface Humidité) |
| `thermostatSetPoint`, `targetSetpointDelta` | -100 à 100, un nombre |
| `thermostatMode` | `AUTO`, `COOL`, `ECO`, `EM_HEAT`, `HEAT` ou `OFF`, l'un des modes de l'appareil |
| `lock` | `"LOCKED"` ou `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` ou `"NOT_DETECTED"` |
| `input` | une entrée, par exemple `HDMI1` |
| `volume`, `volumeDelta`, `mute` | un nombre entier de 0 à 100, une variation de -100 à 100, `"ON"` ou `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } } }
```

Un message construit par votre flux, sans `msg.command`, n'a pas besoin de `msg.acknowledge` : le nœud d'état le traite comme confirmé. Le nœud d'état n'utilise que `msg.payload`, plus `msg.command` et `msg.acknowledge` quand le message vient d'un nœud de commande. Il ignore `msg.topic`.

Le nœud d'état vérifie chaque valeur avant de l'envoyer. Une valeur qui ne respecte pas ces règles n'est pas envoyée, et le nœud affiche un avertissement qui indique quoi corriger, par exemple `brightness must be a whole number from 0 to 100; got 500`. Un nom absent de la liste n'est pas envoyé non plus. `thermostatMode` `ON` est refusé : signalez plutôt le mode dans lequel se trouve le thermostat.

Les noms qui se terminent par Delta modifient la valeur enregistrée : le service a donc d'abord besoin d'une valeur.

`percentage` correspond à l'interface Pourcentage, par exemple la vitesse d'un ventilateur. Ce n'est pas l'humidité : envoyez `humidity` pour cela. La version 0.6.0 des nœuds Node-RED est nécessaire pour `humidity`.

## Quelles interfaces affichent un état {#support}

| Interface | Application Alexa | Google Home |
|---|---|---|
| Alimentation, Luminosité, Couleur, Température de couleur, Serrure, Plage, Thermostat, Capteur de contact | Oui | Oui |
| Pourcentage, Détecteur de mouvement, Capteur de température | Oui | Non |
| Capteur d'humidité | Oui | Thermostats uniquement |
| Entrée, Enceinte | Non | Oui |
| Chaîne, Lecture, Scène, Enceinte (basique) | Non | Non |

L'état de la plage n'arrive à Google que pour les stores, les ventilateurs et les thermostats. Pour un thermostat, Google affiche aussi la température de la pièce si vous envoyez `temperature`, ainsi que l'humidité si vous envoyez aussi `humidity`.
