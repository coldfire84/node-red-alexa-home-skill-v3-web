---
title: "Thermostats : température et mode"
summary: Réglez une température de consigne et un mode, et affichez la température de la pièce.
order: 4
source: 4
related: devices/types, state/report-state, reference/state-messages
---

**Type d'appareil :** Thermostat / CVC. **Interface :** Thermostat. Sur un nouvel appareil, Capteur de température est coché avec lui pour signaler la température de la pièce ; décochez-le si votre thermostat n'a pas de capteur. Ajoutez Humidité pour signaler aussi l'humidité ; Google affiche les deux. Choisissez les modes de votre chauffage ; Chauffage ou Climatisation est obligatoire. Activez **Signaler l'état**. Un thermostat a une seule température de consigne : les thermostats avec des consignes séparées pour le chauffage et la climatisation ne sont pas pris en charge.

Google n'affiche l'humidité que tant que le thermostat signale son mode, sa température de consigne et la température de la pièce.

```warning
Un thermostat en degrés Fahrenheit utilisé avec Google nécessite la version 0.6.0 des nœuds Node-RED, qui indiquent l'unité de l'appareil sur les commandes de Google.
```

## Ce que vous pouvez dire {#say}

```say
« Alexa, mets [[device|Hall Thermostat]] à 21 degrés »
« Alexa, augmente la température de [[device|Hall Thermostat]] »
« Hey Google, mets [[device|Hall Thermostat]] en mode chauffage »
```

## Le flux {#flow}

La fonction garde en mémoire la température de consigne et le mode, les signale comme état et les transmet au nœud de debug : remplacez-le par les nœuds de votre chauffage. La rangée du bas signale la température de la pièce mesurée par un capteur Tasmota.

```flow thermostats
```

## L'importer {#import}

1. Choisissez **Copier le flux**, puis dans Node-RED ouvrez le menu principal et choisissez **Import**. Collez le flux et choisissez **Import**.
2. Double-cliquez sur chaque nœud **alexa-smart-home-v3** (et sur son nœud d'état), choisissez votre compte et votre appareil, puis choisissez **Done**.
3. Choisissez votre broker MQTT dans **tele/hall-sensor/SENSOR** et remplacez le topic par celui de votre capteur.
4. Choisissez **Deploy**. Sous le nœud de l'appareil, vous voyez **connected**.

## Ce qui arrive dans votre flux {#messages}

| Vous dites | msg.command | msg.payload |
|---|---|---|
| « mets à 21 degrés » | `SetTargetTemperature` | `21` |
| « augmente la température » (Alexa uniquement) | `AdjustTargetTemperature` | `1` ou `-1` |
| « mets en mode chauffage » | `SetThermostatMode` | `HEAT`, `COOL`, `AUTO`, `ECO`, `OFF` ou `ON` (Google uniquement) |

Les températures arrivent dans l'unité de l'appareil, venant d'Alexa comme de Google, avec `msg.temperatureScale` réglé sur `CELSIUS` ou `FAHRENHEIT`. Le service convertit une demande faite dans l'autre unité, au demi-degré Celsius ou au degré Fahrenheit entier le plus proche. Une température en dehors de la plage définie pour l'appareil est refusée avant d'arriver dans votre flux. Un changement est aussi vérifié une fois que le service connaît la température de consigne : signalez-la donc depuis votre flux.

## Le mode Marche {#on}

Marche est un mode de Google. Quand Google met un thermostat en marche, votre flux reçoit `SetThermostatMode` avec `ON`. Google veut dire « revenir au mode d'avant l'arrêt ». Le nœud d'état n'accepte pas `ON` comme `thermostatMode` : ne le signalez donc pas. Remettez votre chauffage dans son dernier mode et signalez ce mode, par exemple `HEAT`. Le flux ci-dessus le fait.
