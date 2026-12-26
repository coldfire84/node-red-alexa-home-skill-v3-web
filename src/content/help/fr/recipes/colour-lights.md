---
title: "Lumières de couleur : couleur et nuances de blanc"
summary: Réglez une couleur ou une nuance de blanc par son nom, pour les ampoules qui le permettent.
order: 2
source: 1
related: recipes/lights, reference/messages
device: ColorController
---

**Type d'appareil :** Lumière / Ampoule. **Interfaces :** Alimentation, Luminosité, Couleur, Température de couleur (choisissez celles que votre ampoule possède). Pour Température de couleur, définissez la plage que votre ampoule prend en charge, en kelvins.

## Ce que vous pouvez dire {#say}

```say
« Alexa, mets [[device]] en vert »
« Alexa, mets [[device]] en blanc chaud »
« Hey Google, mets [[device]] en bleu »
```

## Le flux {#flow}

```flow colour-lights
```

## L'importer {#import}

1. Choisissez **Copier le flux**, puis dans Node-RED ouvrez le menu principal et choisissez **Import**. Collez le flux et choisissez **Import**.
2. Double-cliquez sur chaque nœud **alexa-smart-home-v3** (et sur son nœud d'état), choisissez votre compte et votre appareil, puis choisissez **Done**.
3. Double-cliquez sur **Send to the bulb** et choisissez votre broker MQTT. La fonction envoie sur le topic Tasmota [[topic]], formé à partir du nom de votre appareil. Si votre ampoule utilise un autre topic, changez-le dans la fonction.
4. Choisissez **Deploy**. Sous le nœud de l'appareil, vous voyez **connected**.

## Ce qui arrive dans votre flux {#messages}

| Vous dites | msg.command | msg.payload |
|---|---|---|
| « mets en vert » | `SetColor` | `{ "hue": 120, "saturation": 1, "brightness": 1 }` |
| « mets en blanc chaud » | `SetColorTemperature` | `2200` (kelvins) |
| « plus chaud », « plus froid » (Alexa uniquement) | `DecreaseColorTemperature`, `IncreaseColorTemperature` | identique à msg.command |

Les nuances nommées d'Alexa : blanc chaud 2200, blanc doux 2700, blanc 4000, lumière du jour 5500, blanc froid 7000.

```tip
Envoyez comme état soit la couleur, soit la température de couleur, pas les deux dans une même mise à jour : l'une remplace l'autre.
```
