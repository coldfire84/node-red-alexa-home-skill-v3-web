---
title: "Prises et interrupteurs : allumer et éteindre"
summary: Pilotez une prise ou un interrupteur connecté, et gardez les applications à jour quand quelqu'un appuie sur son bouton.
order: 3
source: 1
related: state/report-state, guides/mqtt-tasmota
device: PowerController
---

**Type d'appareil :** Prise connectée ou Interrupteur connecté. **Interface :** Alimentation. Fonctionne avec Alexa et Google. Activez **Signaler l'état** pour l'appareil.

## Ce que vous pouvez dire {#say}

```say
« Alexa, éteins [[device]] »
« Hey Google, allume [[device]] »
```

## Le flux {#flow}

La rangée du haut envoie les commandes à la prise. La rangée du bas écoute les rapports de la prise elle-même : quand quelqu'un appuie sur le bouton de la prise, Alexa et Google affichent aussi le nouvel état. C'est ce qu'on appelle une mise à jour hors bande.

```flow plugs
```

## L'importer {#import}

1. Choisissez **Copier le flux**, puis dans Node-RED ouvrez le menu principal et choisissez **Import**. Collez le flux et choisissez **Import**.
2. Double-cliquez sur chaque nœud **alexa-smart-home-v3** (et sur son nœud d'état), choisissez votre compte et votre appareil, puis choisissez **Done**.
3. Choisissez votre broker MQTT dans les deux nœuds MQTT. Le flux utilise le topic Tasmota [[topic]], formé à partir du nom de votre appareil. Si votre prise utilise un autre topic, changez-le dans la fonction et dans le nœud **mqtt in**.
4. Choisissez **Deploy**. Sous le nœud de l'appareil, vous voyez **connected**.

## Ce qui arrive dans votre flux {#messages}

| Vous dites | msg.command | msg.payload |
|---|---|---|
| « allume » | `TurnOn` | `"ON"` |
| « éteins » | `TurnOff` | `"OFF"` |
